import { definePreview } from '@storybook/react-vite';
import '../src/styles.css';
import { NAMED_THEMES } from '../src/themes/registry';

// Tema: «auto» segue o sistema; «claro» e «escuro» usam o seletor data-theme (plano 17, T6).
export default definePreview({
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
          ...NAMED_THEMES.map((t) => ({ value: t.id, title: t.label })),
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
