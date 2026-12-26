export interface ResolveEditRowKeysArgs {
  readonly selectedRowKeys: readonly string[];
  readonly clickedRowKey: string;
  readonly isIdentityColumn: boolean;
}

export function resolveEditRowKeys(
  args: ResolveEditRowKeysArgs,
): readonly string[] {
  const { selectedRowKeys, clickedRowKey, isIdentityColumn } = args;
  if (
    selectedRowKeys.length > 1 &&
    selectedRowKeys.includes(clickedRowKey) &&
    !isIdentityColumn
  ) {
    return [...selectedRowKeys];
  }
  return [clickedRowKey];
}
