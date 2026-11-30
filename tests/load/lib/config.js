// Configuração comum dos testes de carga (plano: docs/Infraestrutura/teste-de-carga.md, ADR-065).
// Tudo vem de variáveis de ambiente, para o mesmo script rodar na réplica, em hml e na fase 2b.

export const BASE_URL = (__ENV.BASE_URL || 'http://localhost:3000').replace(/\/$/, '');
export const API = `${BASE_URL}/api/v1`;

/**
 * Conta de administrador dedicada ao teste. A senha vem do cofre, nunca do repositório.
 * O padrão (admin do seed) só vale na réplica e na 2b: em hml o setup() exige LOAD_ADMIN_LOGIN.
 */
export const ADMIN_LOGIN = __ENV.LOAD_ADMIN_LOGIN || 'admin@cromocard.dev';
export const ADMIN_PASSWORD = __ENV.LOAD_ADMIN_PASSWORD;

/** false em hml: só leituras do catálogo (seção 4 do plano). */
export const WRITES_ENABLED = (__ENV.WRITES || 'true') === 'true';

/** Nome do ambiente, só para o relatório: replica, hml ou carga (fase 2b). */
export const ENVIRONMENT = __ENV.ENVIRONMENT || 'replica';

/** Meta de volume (seção 1): pico de 70 leituras + 35 escritas por segundo. */
export const PEAK = { reads: 70, writes: 35 };
export const AVERAGE = { reads: 23, writes: 12 };

/** Prefixo das cartas criadas pelo teste: o PATCH e o DELETE só mexem nelas. */
export const LOAD_PREFIX = 'carga-';

/** Access token dura 900 s; renova um pouco antes. */
export const TOKEN_REFRESH_AFTER_MS = 12 * 60 * 1000;
