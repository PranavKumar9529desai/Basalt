export interface LightboxImage {
  url: string;
  target: string;
  alt?: string;
  title?: string;
}

export interface ImageLightboxProps {
  open: boolean;
  items: LightboxImage[];
  activeIndex: number;
  onIndexChange: (index: number) => void;
  onClose: () => void;
  sourceRect?: DOMRect;
  onOpenSystem?: (target: string) => void;
  onCopyImage?: (item: LightboxImage) => void;
}
