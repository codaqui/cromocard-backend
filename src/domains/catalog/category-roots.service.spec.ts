import { describe, expect, it } from 'vitest';

import type { CategoryRootRecord, CategoryRootsRepository } from './category-roots.repository';
import { CategoryRootsService } from './category-roots.service';

function setup(records: CategoryRootRecord[] = []) {
  const calls: string[][] = [];
  const repository: CategoryRootsRepository = {
    findRoots: (ids) => {
      calls.push(ids);
      return Promise.resolve(records.filter(({ categoryId }) => ids.includes(categoryId)));
    },
    findSubtree: (rootId) => Promise.resolve(rootId === 'pokemon' ? ['pokemon', 'sv'] : []),
  };
  return { service: new CategoryRootsService(repository), calls };
}

describe('CategoryRootsService', () => {
  it('L7: devolve a categoria raiz de cada id pedido', async () => {
    const { service } = setup([
      { categoryId: 'selecoes', rootId: 'futebol', rootName: 'Futebol' },
      { categoryId: 'futebol', rootId: 'futebol', rootName: 'Futebol' },
    ]);

    const roots = await service.rootsOf(['selecoes', 'futebol']);

    expect(roots.get('selecoes')).toEqual({ id: 'futebol', name: 'Futebol' });
    expect(roots.get('futebol')).toEqual({ id: 'futebol', name: 'Futebol' });
  });

  it('consulta cada id uma vez só', async () => {
    const { service, calls } = setup();

    await service.rootsOf(['a', 'a', 'b']);

    expect(calls).toEqual([['a', 'b']]);
  });

  it('sem ids, não consulta o banco', async () => {
    const { service, calls } = setup();

    expect(await service.rootsOf([])).toEqual(new Map());
    expect(calls).toEqual([]);
  });

  it('a categoria sem raiz ativa fica de fora do mapa', async () => {
    const { service } = setup();

    expect((await service.rootsOf(['orfa'])).has('orfa')).toBe(false);
  });

  it('CCD078 L6: devolve a raiz e as subcategorias para o filtro', async () => {
    const { service } = setup();

    expect(await service.subtreeOf('pokemon')).toEqual(['pokemon', 'sv']);
  });
});
