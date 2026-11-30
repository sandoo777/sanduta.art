/**
 * Theme - Component Styles
 * Tipuri pentru stilizarea componentelor UI
 */

export interface ComponentsConfig {
  button: ButtonStyle;
  card: CardStyle;
  input: InputStyle;
  badge: BadgeStyle;
  alert: AlertStyle;
  modal: ModalStyle;
}

export interface ButtonStyle {
  borderRadius: string;
  padding: string;
  fontSize: string;
  fontWeight: number;
  textTransform?: 'none' | 'uppercase' | 'capitalize';
  shadow: boolean;
  hover: {
    scale: number;
    brightness: number;
  };
  variants: {
    primary: ComponentVariant;
    secondary: ComponentVariant;
    outline: ComponentVariant;
    ghost: ComponentVariant;
  };
}

export interface CardStyle {
  borderRadius: string;
  padding: string;
  shadow: 'none' | 'sm' | 'md' | 'lg';
  border: boolean;
  backgroundColor: string;
  hoverEffect?: boolean;
  hover: {
    shadow: string;
    transform: string;
  };
}

export interface InputStyle {
  borderRadius: string;
  padding: string;
  fontSize: string;
  borderWidth?: string;
  focusRing?: string;
  border: string;
  focusBorder?: string;
  backgroundColor: string;
}

export interface BadgeStyle {
  borderRadius: string;
  padding: string;
  fontSize: string;
  fontWeight: number;
}

export interface AlertStyle {
  borderRadius: string;
  padding: string;
  border: boolean;
  shadow: string;
  icon?: boolean;
}

export interface ModalStyle {
  borderRadius: string;
  padding: string;
  shadow: string;
  backdrop: string;
  backdropBlur?: string;
  maxWidth: string;
  closeOnBackdrop?: boolean;
}

export interface ComponentVariant {
  background: string;
  color: string;
  border?: string;
}
