// Mistura de requisições da seção 7 do plano: leituras L1–L5 e escritas E1–E3.
import http from 'k6/http';
import { check } from 'k6';
import exec from 'k6/execution';

import { authHeaders } from './auth.js';
import { API, LOAD_PREFIX } from './config.js';

const SEARCH_TERMS = [
  'Pikachu',
  'Dragão',
  'Mago',
  'Guerreiro',
  'Estrela',
  'Brasil',
  'Craque',
  'Escudo',
];

const pick = (list) => list[Math.floor(Math.random() * list.length)];
const ids = (res) => (res.json('data') || []).map((item) => item.id);

function get(session, url, name) {
  const res = http.get(url, { headers: authHeaders(session), tags: { name, kind: 'read' } });
  check(res, { [`${name} 200`]: (r) => r.status === 200 });
  return res;
}

/** Referências usadas pelos filtros e pelas escritas, lidas uma vez no setup(). */
export function loadReferences(session) {
  const albums = get(session, `${API}/admin/catalog/albums?pageSize=100`, 'setup:albums');
  const loadAlbums = get(
    session,
    `${API}/admin/catalog/albums?pageSize=100&q=${LOAD_PREFIX}`,
    'setup:albums',
  );
  const categories = get(
    session,
    `${API}/admin/catalog/categories?pageSize=100`,
    'setup:categories',
  );
  const rarities = get(session, `${API}/admin/catalog/rarities`, 'setup:rarities');
  const languages = get(session, `${API}/admin/catalog/languages`, 'setup:languages');
  return {
    albumIds: ids(albums),
    loadAlbums: (loadAlbums.json('data') || []).map((a) => ({
      id: a.id,
      categoryId: a.categoryId,
    })),
    categoryIds: ids(categories),
    rarityIds: ids(rarities),
    languageIds: ids(languages),
  };
}

function listCards(session, refs) {
  const params = [`page=${1 + Math.floor(Math.random() * 20)}`, 'pageSize=20'];
  const roll = Math.random();
  if (roll < 0.3 && refs.categoryIds.length) params.push(`categoryId=${pick(refs.categoryIds)}`);
  else if (roll < 0.6 && refs.albumIds.length) params.push(`albumId=${pick(refs.albumIds)}`);
  else if (roll < 0.85) params.push(`q=${encodeURIComponent(pick(SEARCH_TERMS))}`);
  get(session, `${API}/admin/catalog/cards?${params.join('&')}`, 'catalog:list-cards');
}

/** Uma leitura, sorteada com os pesos L1 45% · L2 20% · L3 5% · L4 15% · L5 15%. */
export function read(session, refs) {
  const roll = Math.random();
  if (roll < 0.45) return listCards(session, refs);
  if (roll < 0.55)
    return get(session, `${API}/admin/catalog/albums?page=1&pageSize=20`, 'catalog:list-albums');
  if (roll < 0.65)
    return get(
      session,
      `${API}/admin/catalog/categories?page=1&pageSize=20`,
      'catalog:list-categories',
    );
  if (roll < 0.675) return get(session, `${API}/admin/catalog/rarities`, 'catalog:rarities');
  if (roll < 0.7) return get(session, `${API}/admin/catalog/languages`, 'catalog:languages');
  if (roll < 0.775) return get(session, `${API}/admin/dashboard`, 'dashboard:summary');
  if (roll < 0.85)
    return get(session, `${API}/admin/dashboard/recent-sellers`, 'dashboard:recent-sellers');
  const res = http.get(`${API}/settings/public/home.banner`, {
    tags: { name: 'settings:public', kind: 'read' },
  });
  check(res, { 'settings:public 200': (r) => r.status === 200 });
}

// Cartas criadas por este VU: o PATCH e o DELETE só mexem nelas.
const ownCards = [];

function cardNumber(runId) {
  return `${runId}-${exec.vu.idInTest}-${exec.vu.iterationInScenario}`.slice(0, 20);
}

function createCard(session, refs, runId) {
  const album = pick(refs.loadAlbums);
  const body = {
    name: `${LOAD_PREFIX}${pick(SEARCH_TERMS)} ${exec.vu.iterationInScenario}`,
    number: cardNumber(runId),
    frontImageUrl: 'https://example.com/carga.png',
    albumId: album.id,
    categoryId: album.categoryId,
    rarityId: pick(refs.rarityIds),
    languageId: pick(refs.languageIds),
  };
  const res = http.post(`${API}/admin/catalog/cards`, JSON.stringify(body), {
    headers: authHeaders(session),
    tags: { name: 'catalog:create-card', kind: 'write' },
  });
  if (check(res, { 'catalog:create-card 201': (r) => r.status === 201 }))
    ownCards.push(res.json('data.id'));
}

function updateCard(session) {
  const id = pick(ownCards);
  const res = http.patch(
    `${API}/admin/catalog/cards/${id}`,
    JSON.stringify({ description: `editada às ${new Date().toISOString()}` }),
    { headers: authHeaders(session), tags: { name: 'catalog:update-card', kind: 'write' } },
  );
  check(res, { 'catalog:update-card 200': (r) => r.status === 200 });
}

function deleteCard(session) {
  const id = ownCards.splice(Math.floor(Math.random() * ownCards.length), 1)[0];
  const res = http.del(`${API}/admin/catalog/cards/${id}`, null, {
    headers: authHeaders(session),
    tags: { name: 'catalog:delete-card', kind: 'write' },
  });
  check(res, { 'catalog:delete-card 204': (r) => r.status === 204 });
}

/** Uma escrita: E1 criar 50% · E2 editar 40% · E3 excluir 10%. Sem carta própria, cria. */
export function write(session, refs, runId) {
  const roll = Math.random();
  if (ownCards.length === 0 || roll < 0.5) return createCard(session, refs, runId);
  if (roll < 0.9) return updateCard(session);
  return deleteCard(session);
}
