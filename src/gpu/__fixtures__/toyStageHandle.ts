import type { Running } from '../LabStage'

/**
 * What `__fixtures__/toyStage`'s LabStage stand-in hands a test: the toy it built most recently,
 * how many times `make` has finished, and Try again. Its own file, because a constant exported
 * beside a component breaks fast refresh (`react-refresh/only-export-components`).
 */
export const stage: { demo: Running | null; made: number; remake: () => Promise<void> } = {
  demo: null,
  made: 0,
  remake: async () => {},
}
