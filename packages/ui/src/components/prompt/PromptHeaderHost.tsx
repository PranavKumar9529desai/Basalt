import { useLayoutEffect, useRef } from "react";
import type { IconDescriptor } from "../icons";
import {
  PromptHeader,
  type PromptHeaderInputProps,
  type PromptHeaderOptions,
} from "./PromptHeader";

export interface PromptHeaderHostProps {
  value?: string;
  defaultValue?: string;
  onValueChange?: (value: string) => void;
  onInput?: (event: Event) => void;
  onKeyDown?: (event: KeyboardEvent) => void;
  placeholder?: string;
  ariaLabel?: string;
  isLoading?: boolean;
  inputProps?: PromptHeaderInputProps;
  listboxId?: string;
  expanded?: boolean;
  activeDescendant?: string;
  leadingIcon?: IconDescriptor;
  trailing?: IconDescriptor;
  hasValue?: boolean;
  onClear?: () => void;
  onClose?: () => void;
  onInputElement?: (element: HTMLInputElement | null) => void;
}

function headerOptions(props: PromptHeaderHostProps): PromptHeaderOptions {
  const defaultValue =
    props.defaultValue ??
    (typeof props.inputProps?.defaultValue === "string"
      ? props.inputProps.defaultValue
      : undefined);
  return {
    value: props.value,
    defaultValue,
    onValueChange: props.onValueChange,
    onInput: props.onInput,
    onKeyDown: props.onKeyDown,
    placeholder: props.placeholder,
    ariaLabel: props.ariaLabel,
    isLoading: props.isLoading,
    inputProps: props.inputProps,
    listboxId: props.listboxId,
    expanded: props.expanded,
    activeDescendant: props.activeDescendant,
    leadingIcon: props.leadingIcon,
    trailing: props.trailing,
    hasValue: props.hasValue,
    onClear: props.onClear,
    onClose: props.onClose,
  };
}

/** Thin React mount for the imperative prompt header (Search modal seam). */
export function PromptHeaderHost(props: PromptHeaderHostProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const headerRef = useRef<PromptHeader | null>(null);
  const propsRef = useRef(props);
  propsRef.current = props;

  useLayoutEffect(() => {
    const header = new PromptHeader(headerOptions(propsRef.current));
    headerRef.current = header;
    const container = containerRef.current;
    container?.appendChild(header.element);
    propsRef.current.onInputElement?.(header.inputElement);
    return () => {
      propsRef.current.onInputElement?.(null);
      header.destroy();
      headerRef.current = null;
    };
  }, []);

  useLayoutEffect(() => {
    const header = headerRef.current;
    if (!header) return;
    header.update(headerOptions(props));
  });

  return <div ref={containerRef} className="contents" />;
}
