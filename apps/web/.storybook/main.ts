import type { StorybookConfig } from '@storybook/react-vite';

// Storybook local (ADR-0043): só build e servidor locais, sem alojamento nem telemetria.
const config: StorybookConfig = {
  framework: '@storybook/react-vite',
  stories: [
    '../src/ui/stories/**/*.stories.@(ts|tsx)',
    '../src/ui/stories/**/*.mdx',
    // Módulo do Seguidor de preços: histórias de componentes de funcionalidade, com dados sintéticos.
    '../src/modules/price-tracking/**/*.stories.@(ts|tsx)',
    // Seletor de tema da pessoa (preferência de aparência): história com estado local, sem API.
    '../src/theme/**/*.stories.@(ts|tsx)',
  ],
  // Páginas de documentação (tags autodocs): descrição, props e exemplos por componente.
  addons: ['@storybook/addon-docs'],
  // Ordem dos grupos: visão geral primeiro, depois as camadas do DS. Dentro de cada grupo, ordem alfabética.
  storySorts: [
    {
      method: 'alphabetical',
      order: ['Visão geral', 'Primitivos', 'Campos', 'Feedback', 'Padrões'],
    },
  ],
  core: {
    disableTelemetry: true,
  },
  // As páginas das apps instaláveis partem do index.html da aplicação, que o Storybook não tem.
  viteFinal: (vite) => ({
    ...vite,
    plugins: vite.plugins?.filter((plugin) => !(plugin && 'name' in plugin && plugin.name === 'home-erp-web-apps')),
  }),
};

export default config;
