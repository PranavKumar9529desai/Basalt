import { useLayoutEffect, useRef } from "react";

import {
  mountLabeledSelect,
  type LabeledSelectHandle,
  type LabeledSelectOptions,
} from "./Fields.native";
import type { SelectOption } from "./options";

export interface LabeledSelectProps {
  id: string;
  label?: string;
  value: string;
  onValueChange: (value: string) => void;
  options: readonly SelectOption[];
  disabled?: boolean;
  className?: string;
}

/**
 * Thin React adapter over `mountLabeledSelect` for remaining legacy callers
 * (wrapper cleanup deferred to #647).
 */
export function LabeledSelect(props: LabeledSelectProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const handleRef = useRef<LabeledSelectHandle | null>(null);
  const propsRef = useRef(props);
  propsRef.current = props;

  useLayoutEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const handle = mountLabeledSelect(host, {
      id: propsRef.current.id,
      label: propsRef.current.label,
      value: propsRef.current.value,
      options: propsRef.current.options,
      disabled: propsRef.current.disabled,
      className: propsRef.current.className,
      onValueChange: (value) => propsRef.current.onValueChange(value),
    });
    handleRef.current = handle;
    return () => {
      handle.destroy();
      handleRef.current = null;
      host.replaceChildren();
    };
  }, []);

  useLayoutEffect(() => {
    const options: Partial<LabeledSelectOptions> = {
      label: props.label,
      value: props.value,
      options: props.options,
      disabled: props.disabled,
      className: props.className,
      onValueChange: (value) => propsRef.current.onValueChange(value),
    };
    handleRef.current?.update(options);
  });

  return <div ref={hostRef} />;
}
