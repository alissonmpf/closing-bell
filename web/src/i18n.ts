import { createElement, Fragment, type ReactNode } from 'react';
import pt from '../../i18n/pt-BR.json' with { type: 'json' };

// The English text is the key and i18n/pt-BR.json holds the Portuguese. Switching reloads the page,
// so text built at module level can call t() too.
const KEY = 'closing-bell.lang';

export const lang = localStorage.getItem(KEY) === 'en' ? 'en' : 'pt-BR';
export const locale = lang === 'en' ? 'en-US' : 'pt-BR';
document.documentElement.lang = lang;

const dictionary: Record<string, string> = lang === 'pt-BR' ? pt : {};

/** t('{n} stocks', { n: 3 }). A React element as a parameter returns a fragment. */
export function t(text: string, params?: Record<string, ReactNode>): string;
export function t(text: string, params?: Record<string, ReactNode>): ReactNode {
  const template = dictionary[text] ?? text;
  if (!params) return template;
  const parts = template.split(/\{(\w+)\}/).map((part, i) => (i % 2 ? params[part] : part));
  return parts.some((p) => typeof p === 'object') ? createElement(Fragment, null, ...parts) : parts.join('');
}

export function setLang(code: 'pt-BR' | 'en') {
  localStorage.setItem(KEY, code);
  location.reload();
}

// B3 names its sectors in Portuguese only.
const SECTORS_EN: Record<string, string> = {
  'Bens Industriais': 'Industrials',
  'Comunicações': 'Communications',
  'Consumo Cíclico': 'Consumer cyclical',
  'Consumo não Cíclico': 'Consumer non-cyclical',
  'Financeiro': 'Financials',
  'Materiais Básicos': 'Basic materials',
  'Outros': 'Other',
  'Petróleo, Gás e Biocombustíveis': 'Oil, gas and biofuels',
  'Saúde': 'Health care',
  'Tecnologia da Informação': 'Information technology',
  'Utilidade Pública': 'Utilities',
};

/** A sector's name in the interface language; stocks B3 no longer classifies have none. */
export const sectorName = (sector: string | null) =>
  sector === null ? t('Unclassified') : lang === 'en' ? (SECTORS_EN[sector] ?? sector) : sector;
