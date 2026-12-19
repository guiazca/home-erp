import { DocsContainer, type DocsContainerProps } from '@storybook/addon-docs/blocks';
import { addons } from 'storybook/preview-api';
import { themes } from 'storybook/theming';
import { useEffect, useState, type PropsWithChildren } from 'react';

// Tema atual da pré-visualização: o decorator de preview.tsx põe data-theme; «auto» segue o sistema.
function isDark(): boolean {
  const attr = document.documentElement.getAttribute('data-theme');
  if (attr) return attr === 'dark';
  return window.matchMedia('(prefers-color-scheme: dark)').matches;
}

// As páginas de documentação seguem o seletor de tema da toolbar. O DocsContainer do Storybook
// tem tema próprio (claro por omissão), por isso o tema é passado explicitamente e volta a
// calcular-se quando os globals mudam.
export function ThemedDocsContainer(props: PropsWithChildren<DocsContainerProps>) {
  const [dark, setDark] = useState(isDark);
  useEffect(() => {
    const channel = addons.getChannel();
    const update = () => setDark(isDark());
    channel.on('globalsUpdated', update);
    update();
    return () => {
      channel.off('globalsUpdated', update);
    };
  }, []);
  return <DocsContainer {...props} theme={dark ? themes.dark : themes.light} />;
}
