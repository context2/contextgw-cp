// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
// The console's theme: the surfaces, button variants and component overrides of the gateway console, in the product's colours.
import { createOxygenTheme as createTheme, OxygenTheme as baseTheme, type OxygenThemeType as ThemeType } from '@wso2/oxygen-ui';
import { createElement } from 'react';
import { ChevronDown as CaretDown, NoticeError, NoticeInfo, NoticeSuccess, NoticeWarning, X as XIcon } from './icons';

const INTER = "-apple-system, BlinkMacSystemFont, 'SF Pro Text', 'SF Pro Display', 'Inter Variable', Inter, 'Segoe UI', sans-serif";
const VARIANTS = ['h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'subtitle1', 'subtitle2', 'body1', 'body2', 'button', 'caption', 'overline'] as const;

// Kumo's brand blue: #2563eb on light; on dark #3b82f6 for filled controls and the lighter #60a5fa for text, so blue text keeps 4.5:1
const ACCENT = { light: '#2563eb', dark: '#3b82f6', soft: '#60a5fa', deep: '#1d4ed8' };
const shade = (main: string, ch: string, dark: string, dch: string, light: string, lch: string) => ({
  main, mainChannel: ch, dark, darkChannel: dch, light, lightChannel: lch, contrastText: '#ffffff',
});

const baseButtonVariants: unknown[] = baseTheme.components?.MuiButton?.variants ?? [];
const TONES = ['primary', 'secondary', 'info', 'success', 'warning', 'error'] as const;
type Vars = ThemeType['vars'];

// Short names for the palette's CSS variables, so the style sheets and the overrides below read one set:
// --c-accent, --c-text, --c-muted, --c-divider, --c-bg, --c-hover, --c-selected, and --c-<tone> with its -ch channel
const aliases = (v: Vars) => ({
  '--c-accent': 'var(--color-kumo-brand)', '--c-accent-ch': v.palette.primary.mainChannel,
  '--c-text': 'var(--text-color-kumo-default)', '--c-text-ch': v.palette.text.primaryChannel, '--c-muted': 'var(--text-color-kumo-subtle)',
  '--c-divider': 'var(--color-kumo-hairline)', '--c-bg': 'var(--color-kumo-canvas)', '--c-hover': 'var(--color-kumo-tint)',
  '--c-selected': 'var(--color-kumo-fill)', '--c-error-contrast': v.palette.error.contrastText,
  ...Object.fromEntries(TONES.flatMap((t) => [[`--c-${t}`, v.palette[t].main], [`--c-${t}-ch`, v.palette[t].mainChannel]])),
  '--c-success': 'var(--color-kumo-success)', '--c-warning': 'var(--color-kumo-warning)', '--c-error': 'var(--color-kumo-danger)',
  '--c-info': 'var(--color-kumo-info)',
});

// The surfaces: page is the gradient; card for cards, sections, grid cards and tiles; card-raised is solid, for overlays;
// header for table heads and toolbar bands; row-hover; selected; input for fields; accent for highlighted cards.
const SURFACES = {
  light: {
    '--surface-page': 'none',
    '--c-accent-solid': 'var(--color-kumo-brand)',
    '--surface-card': 'var(--color-kumo-base)',
    '--surface-card-border': 'var(--color-kumo-hairline)',
    '--surface-card-shadow': '0 1px 2px rgb(0 0 0 / 4%)',
    '--surface-card-raised': 'var(--color-kumo-base)',
    '--surface-header': 'rgb(0 0 0 / 0.025)',
    '--surface-row-hover': 'rgb(0 0 0 / 0.03)',
    '--surface-selected': 'rgb(var(--c-accent-ch) / 0.08)',
    '--surface-input': 'var(--color-kumo-base)',
    '--surface-accent': 'rgb(var(--c-accent-ch) / 0.06)',
    '--radius-card': '14px',
    '--radius-nested': '10px',
    '--surface-blur': 'saturate(180%) blur(20px)',
  },
  dark: {
    '--surface-page': 'none',
    '--c-accent-solid': 'var(--color-kumo-brand)',
    '--surface-card': 'var(--color-kumo-base)',
    '--surface-card-border': 'var(--color-kumo-hairline)',
    '--surface-card-shadow': 'none',
    '--surface-card-raised': 'var(--color-kumo-elevated)',
    '--surface-header': 'rgb(255 255 255 / 0.025)',
    '--surface-row-hover': 'rgb(255 255 255 / 0.045)',
    '--surface-selected': 'rgb(var(--c-accent-ch) / 0.14)',
    '--surface-input': 'var(--color-kumo-control)',
    '--surface-accent': 'rgb(var(--c-accent-ch) / 0.14)',
  },
};

const ACCENT_VAR = 'var(--c-accent)';
const MUTED = 'var(--c-muted)';
const FOCUS = `2px solid ${ACCENT_VAR}`;
// Every floating surface is the tables' glass: their card tint, hairline and shadow, frosted over what lies behind
const GLASS = {
  backgroundColor: 'var(--surface-card)', backgroundImage: 'none', WebkitBackdropFilter: 'var(--surface-blur)', backdropFilter: 'var(--surface-blur)',
  border: '1px solid var(--surface-card-border)', boxShadow: 'var(--surface-card-shadow)',
};
const ROW_TINT = 'var(--surface-row-hover)';
// Vertical padding that centres one line of text in a field of the given height
const pad = (height: number) => `calc((${height}px - 1.4375em) / 2)`;
// Notices are glass; only the hairline (the tone mixed into the divider) and the icon carry the tone.
// Info takes the accent, which keeps its contrast on dark; an error stays neutral, never red.
const TONE = { info: 'primary', success: 'success', warning: 'warning', error: 'muted' } as const;
const tone = (severity: keyof typeof TONE) => ({
  color: 'var(--c-text)', ...GLASS,
  borderColor: `color-mix(in srgb, var(--c-${TONE[severity]}) 32%, var(--c-divider))`,
  '& .MuiAlert-icon': { color: `var(--c-${TONE[severity]})` },
});
function SelectChevron(props: { className?: string }) {
  return createElement(CaretDown, { ...props, size: 18, 'aria-hidden': true });
}
// Disabled buttons keep their colours at reduced strength, so they still read as buttons
const disabledButton = ({ ownerState }: { ownerState: { variant?: string; color?: string } }) => {
  const c = ownerState.color && ownerState.color !== 'inherit' ? ownerState.color : 'primary';
  const main = `var(--c-${c})`;
  const look = ownerState.variant === 'contained'
    ? { color: c === 'primary' ? '#ffffff' : 'var(--c-error-contrast)', backgroundColor: main }
    : ownerState.variant === 'outlined'
      ? { color: ownerState.color === 'inherit' ? 'var(--c-text)' : main, borderColor: ownerState.color === 'inherit' ? 'var(--c-divider)' : main }
      : { color: 'var(--c-text)' };
  return { '&.Mui-disabled': { ...look, opacity: 0.45, cursor: 'not-allowed', pointerEvents: 'auto', boxShadow: 'none' } };
};
const status = {
  warning: { main: '#a16207', mainChannel: '161 98 7', contrastText: '#ffffff' },
  error: { main: '#dc2626', mainChannel: '220 38 38', contrastText: '#ffffff' },
  success: { main: '#15803d', mainChannel: '21 128 61', contrastText: '#ffffff' },
};

const ThemeConfig = {
  colorSchemes: {
    light: {
      palette: {
        primary: shade(ACCENT.light, '37 99 235', ACCENT.deep, '29 78 216', '#3b82f6', '59 130 246'),
        secondary: shade('#52525b', '82 82 91', '#3a3a40', '58 58 64', '#71717a', '113 113 122'),
        info: shade(ACCENT.light, '37 99 235', ACCENT.deep, '29 78 216', '#3b82f6', '59 130 246'),
        ...status,
        background: { default: '#fafafa', paper: '#ffffff', acrylic: '#ffffffd9' },
        text: { primary: '#171717', secondary: 'rgba(23, 23, 23, 0.62)' },
        accent: shade(ACCENT.light, '37 99 235', ACCENT.deep, '29 78 216', '#3b82f6', '59 130 246'),
        Button: { outlinedColor: ACCENT.light, textHoverColor: ACCENT.light, focusRing: ACCENT.light },
        Breadcrumbs: { linkHoverColor: ACCENT.light },
        Link: { hoverColor: ACCENT.deep, primaryColor: ACCENT.light },
      },
    },
    dark: {
      palette: {
        primary: { ...shade(ACCENT.soft, '96 165 250', '#3b82f6', '59 130 246', '#93c5fd', '147 197 253'), contrastText: '#050507' },
        secondary: shade('#a1a1aa', '161 161 170', '#71717a', '113 113 122', '#d4d4d8', '212 212 216'),
        info: shade(ACCENT.dark, '59 130 246', ACCENT.light, '37 99 235', ACCENT.soft, '96 165 250'),
        warning: { main: '#facc15', mainChannel: '250 204 21', contrastText: '#0a0a0b' },
        error: { main: '#f87171', mainChannel: '248 113 113', contrastText: '#0a0a0b' },
        success: { main: '#4ade80', mainChannel: '74 222 128', contrastText: '#0a0a0b' },
        background: { default: '#0a0a0a', paper: '#1c1c1c', acrylic: '#1c1c1ccc' },
        text: { primary: '#fafafa', secondary: 'rgba(250, 250, 250, 0.6)' },
        accent: shade(ACCENT.dark, '59 130 246', ACCENT.light, '37 99 235', ACCENT.soft, '96 165 250'),
        Button: { outlinedColor: ACCENT.soft, textHoverColor: ACCENT.soft, focusRing: ACCENT.soft },
        Breadcrumbs: { linkHoverColor: ACCENT.soft },
        Link: { hoverColor: '#93c5fd', primaryColor: '#93c5fd' },
      },
    },
  },
  shape: { borderRadius: 10 },
  typography: { fontFamily: INTER, ...Object.fromEntries(VARIANTS.map((v) => [v, { fontFamily: INTER }])) },
  blur: { none: 'none', light: 'blur(2px)', medium: 'blur(10px)', heavy: 'blur(15px)' },
  gradient: {
    primary: 'linear-gradient(var(--c-accent-solid), var(--c-accent-solid))',
    secondary: 'linear-gradient(var(--c-accent-solid), var(--c-accent-solid))',
  },
  components: {
    MuiCssBaseline: {
      styleOverrides: (theme: ThemeType) => ({
        ':root': { ...aliases(theme.vars), ...SURFACES.light },
        "html[data-color-scheme='dark']": SURFACES.dark,
        // The ground: a soft glow of the product blue over the background colour
        "html[data-color-scheme='dark'] body": { backgroundAttachment: 'fixed', backgroundImage: 'var(--surface-page)', backgroundBlendMode: 'screen' },
        "html[data-color-scheme='light'] body": { backgroundAttachment: 'fixed', backgroundImage: 'var(--surface-page)' },
      }),
    },
    MuiTypography: { styleOverrides: { h5: { fontWeight: 500 } } },
    MuiCard: { styleOverrides: { root: { backgroundColor: 'var(--surface-card)', border: '1px solid var(--surface-card-border)', boxShadow: 'var(--surface-card-shadow)', backgroundImage: 'none' } } },
    MuiAppBar: { styleOverrides: { root: { boxShadow: 'none' } } },
    MuiDataGrid: {
      styleOverrides: {
        // The grid paints nothing of its own: the card shows through, the header is the header band, no stripes
        root: {
          '--DataGrid-containerBackground': 'var(--surface-header)', '--DataGrid-pinnedBackground': 'var(--surface-card-raised)',
          '--DataGrid-rowBorderColor': 'var(--c-divider)', backgroundColor: 'transparent', border: 0,
        },
        columnHeaders: { backgroundColor: 'var(--surface-header)' },
        columnHeader: { backgroundColor: 'var(--surface-header)' },
        filler: { backgroundColor: 'transparent' },
        row: { backgroundColor: 'transparent', '&:hover': { backgroundColor: 'var(--surface-row-hover)' }, '&.Mui-selected, &.Mui-selected:hover': { backgroundColor: 'var(--surface-selected)' },
          '&.even, &.odd, &:nth-of-type(odd), &:nth-of-type(even)': { backgroundColor: 'transparent' } },
        footerContainer: { backgroundColor: 'transparent' },
        overlay: { backgroundColor: 'transparent' },
        virtualScroller: { backgroundColor: 'transparent' },
      },
    },
    MuiTableCell: { styleOverrides: { head: { backgroundColor: 'var(--surface-header)' } } },
    MuiPaper: {
      styleOverrides: {
        // Every card: one translucent tint over the ground, one hairline, one soft shadow; a card inside a card adds no second tint
        root: {
          backgroundColor: 'var(--surface-card)', backgroundImage: 'none', border: '1px solid var(--surface-card-border)',
          boxShadow: 'var(--surface-card-shadow)', WebkitBackdropFilter: 'none', backdropFilter: 'none',
          '.MuiPaper-root &:not(.MuiAlert-root):not(.MuiPopover-paper):not(.MuiMenu-paper)': { backgroundColor: 'transparent', boxShadow: 'none', borderRadius: 12 },
        },
      },
    },
    MuiButton: {
      styleOverrides: {
        // Rounded rectangles: 36px high (28 small, 44 large), the glyph 16px and 8px off the label
        root: (p: { ownerState: { variant?: string; color?: string } }) => ({
          borderRadius: 10, textTransform: 'none', fontWeight: 500, fontSize: '0.875rem', lineHeight: 1.43, whiteSpace: 'nowrap', transition: 'background-color .2s ease, border-color .2s ease, color .2s ease',
          '& .MuiButton-startIcon, & .MuiButton-endIcon': { margin: 0 }, '& .MuiButton-startIcon svg, & .MuiButton-endIcon svg': { width: 16, height: 16 },
          gap: 8, ...disabledButton(p),
        }),
        sizeMedium: { height: 36, padding: '0 16px', '&.MuiButton-outlined': { padding: '0 15px' } },
        sizeSmall: { height: 28, padding: '0 11px', gap: 6, fontSize: '0.8125rem', '&.MuiButton-outlined': { padding: '0 10px' } },
        sizeLarge: { height: 44, padding: '0 22px', fontSize: '0.9375rem' },
        text: ({ theme }: { theme: ThemeType }) => ({
          color: theme.vars.palette.text.primary,
          '&:hover': { backgroundColor: `rgba(${theme.vars.palette.primary.mainChannel} / 0.06)`, color: theme.vars.palette.text.primary },
        }),
      },
      variants: [
        ...baseButtonVariants,
        {
          props: { variant: 'contained', color: 'primary' },
          style: ({ theme }: { theme: ThemeType }) => ({
            backgroundImage: theme.gradient.primary, color: '#ffffff',
            '&:hover, &.Mui-focusVisible, &:active': { backgroundImage: theme.gradient.primary, color: '#ffffff' },
            '&.Mui-disabled': { backgroundImage: theme.gradient.primary, color: '#ffffff' },
          }),
        },
        {
          props: { variant: 'contained', color: 'error' },
          style: { color: 'var(--c-error-contrast)', '&:hover': { color: 'var(--c-error-contrast)' } },
        },
        {
          props: { variant: 'outlined', color: 'primary' },
          style: ({ theme }: { theme: ThemeType }) => ({
            color: theme.vars.palette.primary.main, borderColor: theme.vars.palette.primary.main,
            '&:hover, &.Mui-focusVisible': { backgroundColor: `rgba(${theme.vars.palette.primary.mainChannel} / 0.06)`, borderColor: theme.vars.palette.primary.main, color: theme.vars.palette.primary.main },
          }),
        },
        {
          props: { variant: 'text', color: 'primary' },
          style: ({ theme }: { theme: ThemeType }) => ({
            color: theme.vars.palette.text.primary,
            '&:hover, &.Mui-focusVisible': { backgroundColor: `rgba(${theme.vars.palette.primary.mainChannel} / 0.06)`, color: theme.vars.palette.text.primary },
          }),
        },
      ],
    },
    MuiChip: {
      defaultProps: { size: 'small' },
      styleOverrides: {
        root: { fontWeight: 500, fontSize: '0.75rem', maxWidth: '100%', '& .MuiChip-icon': { width: 14, height: 14, marginLeft: 8 } },
        sizeSmall: { height: 24 },
        sizeMedium: { height: 28, fontSize: '0.8125rem' },
        outlined: { borderColor: 'currentColor', '&.MuiChip-colorDefault': { borderColor: 'var(--c-divider)' } },
        deleteIcon: { width: 16, height: 16 },
      },
    },
    MuiLink: { styleOverrides: { root: ({ theme }: { theme: ThemeType }) => ({ color: theme.vars.palette.primary.main, '&:focus-visible': { outline: FOCUS, outlineOffset: 2, borderRadius: 4 } }) } },
    // One focus ring for everything a keyboard can reach: 2px accent, 2px off the edge
    MuiButtonBase: { styleOverrides: { root: { '&.Mui-focusVisible': { outline: FOCUS, outlineOffset: 2 } } } },
    MuiIconButton: {
      styleOverrides: {
        // 40px to hit, 18px glyph; a small one (in a field or a chip) is 32px
        root: { width: 40, height: 40, padding: 0, flexShrink: 0, '& svg': { width: 18, height: 18 },
          '&.Mui-disabled': { opacity: 0.45, cursor: 'not-allowed', pointerEvents: 'auto', color: 'inherit' } },
        sizeSmall: { width: 32, height: 32, '& svg': { width: 16, height: 16 } },
        sizeLarge: { width: 48, height: 48, '& svg': { width: 20, height: 20 } },
      },
    },
    // Fields: one height (40, or 36 dense), 8px corners, label above at 14px medium, hint under it at 12px
    MuiTextField: { defaultProps: { size: 'small' } },
    MuiSelect: {
      defaultProps: { size: 'small', IconComponent: SelectChevron },
      styleOverrides: {
        select: {
          '&.MuiOutlinedInput-input': { paddingTop: pad(40), paddingBottom: pad(40), minHeight: '1.4375em', display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 },
          '&.MuiSelect-select.MuiInputBase-input.MuiOutlinedInput-input': { paddingRight: 40 },  // the chevron's room: text never runs under it
          '.kit-dense &.MuiOutlinedInput-input': { paddingTop: pad(36), paddingBottom: pad(36) },
        },
        icon: { right: 12, width: 18, height: 18, top: '50%', transform: 'translateY(-50%)', color: MUTED },
        iconOpen: { transform: 'translateY(-50%) rotate(180deg)' },
      },
    },
    MuiInputBase: {
      styleOverrides: {
        root: { '&.Mui-disabled': { cursor: 'not-allowed', '& *': { cursor: 'not-allowed' } }, '& .MuiInputAdornment-root svg': { width: 18, height: 18 } },
        input: {
          '&::placeholder': { color: MUTED, opacity: 1 },
          '&.Mui-disabled': { color: 'var(--c-text)', WebkitTextFillColor: 'var(--c-text)' },
        },
      },
    },
    MuiOutlinedInput: {
      styleOverrides: {
        input: { paddingLeft: 12, paddingRight: 12 },
        root: {
          fontSize: '0.875rem', borderRadius: 8, minHeight: 40, backgroundColor: 'var(--surface-input)',
          '&.MuiInputBase-multiline': { padding: '9px 12px' },
          '&.MuiInputBase-multiline .MuiOutlinedInput-input': { padding: 0 },
          '.kit-dense &': { minHeight: 36 },
          '.kit-dense & .MuiOutlinedInput-input:not(.MuiSelect-select):not(.MuiInputBase-inputMultiline)': { paddingTop: pad(36), paddingBottom: pad(36) },
          '&:hover:not(.Mui-disabled):not(.Mui-error) .MuiOutlinedInput-notchedOutline': { borderColor: MUTED },
          // Focus: the edge turns accent and the ring sits 2px outside it, as on every other control
          '&.Mui-focused:not(.Mui-error) .MuiOutlinedInput-notchedOutline': { borderColor: ACCENT_VAR, borderWidth: 1 },
          '&.Mui-focused .MuiOutlinedInput-notchedOutline': { borderWidth: 1 },
          '&.Mui-focused': { outline: FOCUS, outlineOffset: 2, boxShadow: 'none' },
          '&.Mui-focused.Mui-error': { outline: '2px solid var(--c-error)' },
          '&.Mui-error .MuiOutlinedInput-notchedOutline': { borderColor: 'var(--c-error)' },
          '&.Mui-disabled': { opacity: 0.6 },
          '&.Mui-disabled .MuiOutlinedInput-notchedOutline': { borderColor: 'var(--c-divider)', borderStyle: 'dashed' },
          '& .MuiInputAdornment-positionStart': { marginLeft: 0, marginRight: -4, color: MUTED },
          '&.MuiInputBase-adornedStart': { paddingLeft: 12 },
          '&.MuiInputBase-adornedEnd': { paddingRight: 8 },
        },
        notchedOutline: { borderColor: 'var(--c-divider)' },
      },
    },
    MuiFormControl: { styleOverrides: { root: { '& > .MuiFormLabel-root + .MuiTextField-root': { marginTop: 0 } } } },
    MuiFormLabel: {
      styleOverrides: {
        root: {
          fontSize: '0.875rem', fontWeight: 500, lineHeight: 1.43, color: 'var(--c-text)', marginBottom: 6,
          '&.Mui-focused, &.Mui-error': { color: 'var(--c-text)' },
          '&.Mui-disabled': { color: 'var(--c-text)', opacity: 0.6 },
        },
        asterisk: { color: 'var(--c-error)', marginLeft: 2, '&.Mui-error': { color: 'var(--c-error)' } },
      },
    },
    MuiFormHelperText: {
      styleOverrides: {
        root: { fontStyle: 'normal', fontSize: '0.75rem', lineHeight: 1.5, margin: '4px 0 0', color: MUTED, '&.Mui-disabled': { color: MUTED },
          '&.Mui-error': { color: 'var(--c-text)' } },
      },
    },
    MuiFormControlLabel: {
      styleOverrides: {
        root: { marginLeft: -8, marginRight: 0, gap: 4, '&.Mui-disabled': { cursor: 'not-allowed', opacity: 0.6 } },
        label: { fontSize: '0.875rem', '&.Mui-disabled': { color: 'var(--c-text)' } },
      },
    },
    MuiCheckbox: {
      defaultProps: { size: 'small', disableRipple: true },
      styleOverrides: {
        root: { padding: 8, borderRadius: 6, color: MUTED, '&.Mui-checked, &.MuiCheckbox-indeterminate': { color: ACCENT_VAR },
          '&.Mui-disabled': { color: MUTED, opacity: 0.5 } },
      },
    },
    MuiRadio: {
      defaultProps: { size: 'small', disableRipple: true },
      styleOverrides: { root: { padding: 8, color: MUTED, '&.Mui-checked': { color: ACCENT_VAR }, '&.Mui-disabled': { color: MUTED, opacity: 0.5 } } },
    },
    MuiSwitch: {
      defaultProps: { disableRipple: true },
      styleOverrides: {
        // A 36 by 20 track with a 16px thumb; the ring goes round the track
        root: { width: 52, height: 36, padding: 8, overflow: 'visible', '&:has(.Mui-focusVisible) .MuiSwitch-track': { outline: FOCUS, outlineOffset: 2 } },
        switchBase: {
          padding: 10, '&.Mui-focusVisible': { outline: 'none' },
          '&.Mui-checked': { transform: 'translateX(16px)', color: '#ffffff' },
          '&.Mui-checked + .MuiSwitch-track': { backgroundColor: ACCENT_VAR, opacity: 1 },
          '&.Mui-disabled': { cursor: 'not-allowed', pointerEvents: 'auto', color: '#ffffff' },
          '&.Mui-disabled + .MuiSwitch-track': { opacity: 0.4 },
          '&.Mui-disabled .MuiSwitch-thumb': { color: '#ffffff' },
        },
        thumb: { width: 16, height: 16, boxShadow: 'none', color: '#ffffff' },
        track: { borderRadius: 10, opacity: 1, backgroundColor: 'rgb(var(--c-text-ch, 113 113 122) / 0.32)' },
      },
    },
    MuiAutocomplete: {
      defaultProps: { popupIcon: createElement(CaretDown, { size: 18 }), clearIcon: createElement(XIcon, { size: 16 }) },
      styleOverrides: {
        root: {
          '& .MuiOutlinedInput-root.MuiInputBase-sizeSmall': { paddingTop: 3, paddingBottom: 3, paddingLeft: 6, gap: 4 },
          '& .MuiOutlinedInput-root.MuiInputBase-sizeSmall .MuiAutocomplete-input': { paddingLeft: 6 },
          '.kit-dense & .MuiOutlinedInput-root.MuiInputBase-sizeSmall': { paddingTop: 1, paddingBottom: 1 },
          '& .MuiOutlinedInput-root .MuiAutocomplete-input': { padding: '6px 4px', minWidth: 60 },
          '& .MuiAutocomplete-tag': { margin: 0 },
        },
        paper: { marginTop: 4, ...GLASS, borderRadius: 8 },
        listbox: { padding: 4, maxHeight: 320 },
        option: {
          minHeight: '40px !important', fontSize: '0.875rem', borderRadius: 6, gap: 8,
          '&.Mui-focused, &[aria-selected="true"]': { backgroundColor: `${ROW_TINT} !important` },
        },
        noOptions: { fontSize: '0.875rem', color: MUTED },
        loading: { fontSize: '0.875rem', color: MUTED },
        endAdornment: { right: '8px !important', display: 'flex', alignItems: 'center' },
        popupIndicator: { width: 28, height: 28, color: MUTED, '& svg': { width: 18, height: 18 } },
        clearIndicator: { width: 28, height: 28, '& svg': { width: 16, height: 16 } },
      },
    },
    // Menus and popovers: the glass, 8px corners, rows 40px high
    MuiPopover: { styleOverrides: { paper: { ...GLASS, borderRadius: 8 } } },
    MuiMenu: { styleOverrides: { paper: { maxHeight: 360, minWidth: 160 }, list: { padding: 4 } } },
    MuiMenuItem: {
      styleOverrides: {
        root: {
          minHeight: 40, fontSize: '0.875rem', borderRadius: 6, gap: 8,
          '&:hover, &.Mui-focusVisible': { outline: 'none', backgroundColor: ROW_TINT },
          '&.Mui-selected, &.Mui-selected:hover, &.Mui-selected.Mui-focusVisible': { backgroundColor: ROW_TINT },
          '&.Mui-disabled': { opacity: 0.5 },
          '& svg': { width: 16, height: 16 },
        },
      },
    },
    MuiListSubheader: { styleOverrides: { root: { lineHeight: '32px', fontSize: '0.75rem', fontWeight: 600, color: MUTED, background: 'transparent' } } },
    MuiTooltip: {
      defaultProps: { arrow: true, enterDelay: 300 },
      styleOverrides: {
        tooltip: { ...GLASS, color: 'var(--c-text)', fontSize: '0.75rem', fontWeight: 400, lineHeight: 1.45, padding: '6px 10px', borderRadius: 6, maxWidth: 300 },
        arrow: { color: 'var(--surface-card)', '&::before': { border: '1px solid var(--surface-card-border)' } },
      },
    },
    // Notices: compact, on the glass, a hairline in their tone, 8px corners, an outlined icon at 18px in the tone
    MuiAlert: {
      defaultProps: { iconMapping: { success: createElement(NoticeSuccess), info: createElement(NoticeInfo), warning: createElement(NoticeWarning), error: createElement(NoticeError) } },
      styleOverrides: {
        root: { borderRadius: 8, boxShadow: 'none', alignItems: 'flex-start', padding: '8px 12px', fontSize: '0.875rem', lineHeight: '20px', border: '1px solid',
          '& .MuiAlert-icon': { padding: '4px 0', marginRight: 10, opacity: 1 }, '& .MuiAlert-icon > svg': { width: 18, height: 18 }, '& .MuiAlert-icon .MuiCircularProgress-root': { display: 'block' },
          '& .MuiAlert-message': { padding: '4px 0', minWidth: 0, flex: 1, overflowWrap: 'anywhere' },
          '& .MuiAlert-action': { padding: 0, marginRight: -4, marginLeft: 8, alignItems: 'center', gap: 4 },
          '& .MuiAlert-action .MuiIconButton-root': { width: 28, height: 28, color: 'var(--c-muted)' },
          '& .MuiAlert-action .MuiIconButton-root svg': { width: 16, height: 16 },
          variants: (['info', 'success', 'warning', 'error'] as const).map((t) => ({ props: { severity: t }, style: tone(t) })) },
      },
    },
    MuiAlertTitle: { styleOverrides: { root: { fontSize: '0.875rem', fontWeight: 600, margin: '0 0 2px', lineHeight: 1.5 } } },
    MuiDialog: {
      styleOverrides: {
        root: ({ theme }: { theme: ThemeType }) => ({ '& .MuiBackdrop-root': { WebkitBackdropFilter: theme.blur.light, backdropFilter: theme.blur.light } }),
        paper: { ...GLASS, borderRadius: 16 },
      },
    },
    MuiDialogTitle: { styleOverrides: { root: { fontSize: '1.125rem', fontWeight: 600, padding: '20px 24px 8px' } } },
    MuiDialogContent: { styleOverrides: { root: { padding: '8px 24px 24px' } } },
    MuiDrawer: {
      styleOverrides: {
        paper: { ...GLASS, border: 0, borderLeft: '1px solid var(--surface-card-border)', borderRadius: 0 },
      },
    },
    MuiTabs: { styleOverrides: { root: { minHeight: 48 }, indicator: { height: 2 }, scrollButtons: { width: 32, '&.Mui-disabled': { opacity: 0.3 } } } },
    MuiTab: {
      styleOverrides: {
        root: { minHeight: 48, padding: '12px 16px', textTransform: 'none', fontSize: '0.9375rem', fontWeight: 500, flexDirection: 'row', gap: 8,
          '& > svg, & .MuiTab-iconWrapper': { width: 16, height: 16, margin: 0 },
          '&.Mui-focusVisible': { outline: FOCUS, outlineOffset: -2, borderRadius: 8 },
          '&.Mui-disabled': { opacity: 0.5, cursor: 'not-allowed', pointerEvents: 'auto' } },
      },
    },
    MuiBreadcrumbs: { styleOverrides: { root: { fontSize: '0.8125rem' }, separator: { marginLeft: 6, marginRight: 6, color: MUTED } } },
    MuiToggleButton: {
      styleOverrides: {
        root: { textTransform: 'none', fontSize: '0.875rem', fontWeight: 500, height: 36, padding: '0 14px', '& svg': { width: 16, height: 16 },
          '&.Mui-disabled': { color: MUTED, opacity: 0.6, cursor: 'not-allowed', pointerEvents: 'auto' } },
      },
    },
    MuiTablePagination: {
      styleOverrides: {
        root: { fontSize: '0.875rem' }, selectLabel: { fontSize: '0.875rem' }, displayedRows: { fontSize: '0.875rem' },
        select: { paddingRight: '28px !important', paddingLeft: 8 }, selectIcon: { right: 4 }, input: { minHeight: 32 },
      },
    },
  },
};

export const theme = createTheme(ThemeConfig as Parameters<typeof createTheme>[0], baseTheme);
