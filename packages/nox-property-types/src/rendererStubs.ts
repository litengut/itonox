/**
 * Renderers that show nothing. Tests run Solid's server build, where the UI
 * kit cannot even be imported, so vitest maps the renderer modules here
 * (see `vitest.config.mts`). Types and catalogs behave the same without them.
 */
export const ScalarRenderer = () => null;
export const ChoiceRenderer = () => null;
export const ListRenderer = () => null;
