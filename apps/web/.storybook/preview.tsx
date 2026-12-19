import { definePreview } from '@storybook/react-vite';
import * as addonDocs from '@storybook/addon-docs/preview';
import { ThemedDocsContainer } from './docs-container';
import '../src/styles.css';

// Tema: «auto» segue o sistema; «claro» e «escuro» usam o seletor data-theme (plano 17, T6).
export default definePreview({
  // Páginas de documentação (renderer do addon-docs): sem isto, o modo docs não renderiza.
  addons: [addonDocs],
  parameters: {
    docs: {
      container: ThemedDocsContainer,
    },
  },
  globalTypes: {
    theme: {
      description: 'Tema da interface',
      toolbar: {
        title: 'Tema',
        icon: 'mirror',
        items: [
          { value: 'auto', title: 'Automático' },
          { value: 'light', title: 'Claro' },
          { value: 'dark', title: 'Escuro' },
        ],
        dynamicTitle: true,
      },
    },
  },
  initialGlobals: { theme: 'auto' },
  decorators: [
    (Story, context) => {
      const theme = String(context.globals.theme);
      if (theme === 'auto') document.documentElement.removeAttribute('data-theme');
      else document.documentElement.setAttribute('data-theme', theme);
      return <Story />;
    },
  ],
});
