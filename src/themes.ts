export interface ThemeOption {
  id: string;
  name: string;
  description: string;
  swatches: [string, string, string];
  isDark?: boolean;
}

export const THEME_OPTIONS: ThemeOption[] = [
  {
    id: 'pastel',
    name: "Coco's Pastel",
    description: 'Rosa blush, crema y dorado clásico',
    swatches: ['#FFF9F5', '#B83D5E', '#D4AF37']
  },
  {
    id: 'cream',
    name: 'Crema Clásico',
    description: 'Vainilla tibia, caramelo y oro suave',
    swatches: ['#FDF8F0', '#9A5B25', '#D4A437']
  },
  {
    id: 'chocolate',
    name: 'Chocolate & Oro',
    description: 'Modo oscuro cacao con brillos dorados',
    swatches: ['#1E130E', '#F0B6C5', '#E2BD52'],
    isDark: true
  },
  {
    id: 'mint',
    name: 'Menta Vintage',
    description: 'Verde menta suave, porcelana y oro',
    swatches: ['#F4FAF8', '#1F6F5E', '#C9A434']
  },
  {
    id: 'lavender',
    name: 'Lavanda Dulce',
    description: 'Lavanda pastel, crema y ciruela',
    swatches: ['#F9F6FC', '#7B468A', '#CFA43B']
  }
];

export function applyTheme(themeId: string | undefined): void {
  const valid = THEME_OPTIONS.some((t) => t.id === themeId) ? themeId! : 'pastel';
  document.documentElement.dataset.theme = valid;
}
