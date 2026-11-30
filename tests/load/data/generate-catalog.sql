-- Gerador de volume para o teste de carga (plano, seção 6): leva o catálogo à ordem de grandeza do protótipo.
-- Roda depois das migrations e do seed (precisa das raridades e dos idiomas). Idempotente: apaga o que gerou antes.
-- Uso: psql -v ON_ERROR_STOP=1 -f generate-catalog.sql
-- Tudo o que ele cria tem o prefixo "carga-" (nome, título, slug ou e-mail).

BEGIN;

DELETE FROM cards WHERE album_id IN (SELECT id FROM albums WHERE title LIKE 'carga-%');
DELETE FROM albums WHERE title LIKE 'carga-%';
DELETE FROM categories WHERE slug LIKE 'carga-%';
DELETE FROM users WHERE email LIKE 'carga-%@cromocard.dev';

INSERT INTO categories (name, slug, description, display_order)
SELECT format('carga-Franquia %s', n), format('carga-franquia-%s', n), 'Gerada para o teste de carga', 100 + n
FROM generate_series(1, 30) AS n;

INSERT INTO albums (category_id, title, publisher, year, total_cards)
SELECT c.id, format('carga-Álbum %s', n), 'Editora Carga', 2000 + n % 26, 1200
FROM generate_series(1, 150) AS n
JOIN LATERAL (
  SELECT id FROM categories WHERE slug = format('carga-franquia-%s', 1 + n % 30)
) AS c ON true;

WITH words AS (
  SELECT ARRAY['Pikachu','Dragão','Mago','Guerreiro','Estrela','Brasil','Craque','Escudo','Fênix','Titã',
               'Sombra','Relâmpago','Goleiro','Artilheiro','Cavaleiro','Lua','Sol','Tempestade'] AS w
),
refs AS (
  SELECT (SELECT array_agg(id ORDER BY id) FROM rarities WHERE deleted_at IS NULL) AS rarities,
         (SELECT array_agg(id ORDER BY id) FROM languages) AS languages
),
albums_numbered AS (
  SELECT id, category_id, row_number() OVER (ORDER BY title) AS a FROM albums WHERE title LIKE 'carga-%'
)
INSERT INTO cards (album_id, category_id, rarity_id, language_id, name, number, code, front_image_url, status)
SELECT al.id,
       al.category_id,
       refs.rarities[1 + (al.a + n) % array_length(refs.rarities, 1)],
       refs.languages[1 + n % array_length(refs.languages, 1)],
       format('carga-%s %s', words.w[1 + (al.a * 7 + n) % array_length(words.w, 1)], n),
       n::text,
       format('CG-%s-%s', al.a, n),
       'https://example.com/carga.png',
       'ACTIVE'
FROM albums_numbered al
CROSS JOIN generate_series(1, 1200) AS n
CROSS JOIN words
CROSS JOIN refs;

INSERT INTO users (name, email, role, status, email_verified, terms_accepted, username, created_at)
SELECT format('Colecionador Carga %s', n),
       format('carga-%s@cromocard.dev', n),
       (CASE WHEN n % 10 = 0 THEN 'SELLER' ELSE 'CUSTOMER' END)::user_role,
       'ACTIVE',
       true,
       true,
       format('carga_%s', n),
       now() - (n % 200) * interval '1 day'
FROM generate_series(1, 1000) AS n;

COMMIT;

ANALYZE categories;
ANALYZE albums;
ANALYZE cards;
ANALYZE users;

SELECT (SELECT count(*) FROM categories) AS categorias,
       (SELECT count(*) FROM albums) AS albuns,
       (SELECT count(*) FROM cards) AS cartas,
       (SELECT count(*) FROM users) AS usuarios;
