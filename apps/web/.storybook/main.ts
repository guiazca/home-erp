import type { StorybookConfig } from '@storybook/react-vite';

// Storybook local (ADR-0039): só build e servidor locais, sem alojamento nem telemetria.
const config: StorybookConfig = {
  framework: '@storybook/react-vite',
  stories: ['../src/ui/stories/**/*.stories.@(ts|tsx)'],
  core: {
    disableTelemetry: true,
  },
};

export default config;
