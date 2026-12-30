// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import { composeStories } from '@storybook/react-vite';
import * as chartStories from './PriceChart.stories';
import * as tableStories from './ObservationsTable.stories';
import * as alertStories from './AlertsPanel.stories';

afterEach(cleanup);

describe('Seguidor de preços: histórias do Storybook', () => {
  it('desenha o gráfico com linha de evolução e linha de preço-alvo', () => {
    const { Descida } = composeStories(chartStories);
    render(<Descida />);

    const chart = screen.getByRole('img', { name: 'Evolução do preço' });
    expect(chart.querySelector('polyline')).not.toBeNull();
    expect(within(chart).getByTestId('target-line')).toBeTruthy();
  });

  it('não desenha nada sem leituras', () => {
    const { SemLeituras } = composeStories(chartStories);
    const { container } = render(<SemLeituras />);

    expect(container.querySelector('svg')).toBeNull();
  });

  it('mostra uma leitura sem linha, só o ponto', () => {
    const { UmaLeitura } = composeStories(chartStories);
    render(<UmaLeitura />);

    const chart = screen.getByRole('img', { name: 'Evolução do preço' });
    expect(chart.querySelector('polyline')).toBeNull();
    expect(chart.querySelectorAll('circle')).toHaveLength(1);
  });

  it('lista o histórico com preço formatado em euros', () => {
    const { ComHistorico } = composeStories(tableStories);
    render(<ComHistorico />);

    const table = screen.getByRole('table');
    expect(within(table).getAllByRole('row')).toHaveLength(4); // cabeçalho + 3 leituras
    expect(within(table).getAllByText('39,90 €')).toHaveLength(2);
    expect(within(table).getByText('Esgotado')).toBeTruthy();
    expect(within(table).getByText('Indicado por IA')).toBeTruthy();
  });

  it('mostra a mensagem de histórico vazio', () => {
    const { Vazio } = composeStories(tableStories);
    render(<Vazio />);

    expect(screen.getByText('Ainda não há observações de preço.')).toBeTruthy();
  });

  it('lista os alertas por ordem e marca como lidos só os não lidos', () => {
    const { Com } = composeStories(alertStories);
    render(<Com />);

    const list = screen.getByRole('list', { name: 'Alertas de preço' });
    expect(within(list).getAllByRole('listitem')).toHaveLength(2);
    expect(within(list).getByRole('button', { name: 'Marcar como lido: Monitor 27 polegadas' })).toBeTruthy();
    expect(within(list).getByText('Por ler')).toBeTruthy();
  });

  it('mostra a mensagem de alertas vazios', () => {
    const { Vazio } = composeStories(alertStories);
    render(<Vazio />);

    expect(screen.getByText('Ainda não há alertas de preço.')).toBeTruthy();
  });
});
