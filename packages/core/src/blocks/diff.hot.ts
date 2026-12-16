export interface Hunk {
  baseFrom: number;
  baseTo: number;
  otherFrom: number;
  otherTo: number;
}

export type Same<T> = (a: T, b: T) => boolean;

type Equal = (row: number, column: number) => boolean;

const traceLimit = 4_000_000;

function shortestTrace(
  rows: number,
  columns: number,
  equal: Equal,
): Int32Array[] | null {
  const max = rows + columns;
  const offset = max + 1;
  const frontier = new Int32Array(2 * max + 3);
  const trace: Int32Array[] = [];
  let stored = 0;
  for (let depth = 0; depth <= max; depth += 1) {
    stored += 2 * depth + 1;
    if (stored > traceLimit) return null;
    for (let diagonal = -depth; diagonal <= depth; diagonal += 2) {
      const down = frontier[offset + diagonal + 1] ?? 0;
      const right = frontier[offset + diagonal - 1] ?? 0;
      let row =
        diagonal === -depth || (diagonal !== depth && right < down)
          ? down
          : right + 1;
      let column = row - diagonal;
      while (row < rows && column < columns && equal(row, column)) {
        row += 1;
        column += 1;
      }
      frontier[offset + diagonal] = row;
      if (row >= rows && column >= columns) {
        trace.push(frontier.slice(offset - depth, offset + depth + 1));
        return trace;
      }
    }
    trace.push(frontier.slice(offset - depth, offset + depth + 1));
  }
  return trace;
}

function matchesFromTrace(
  trace: Int32Array[],
  rows: number,
  columns: number,
): number[] {
  const matches: number[] = [];
  let row = rows;
  let column = columns;
  for (let depth = trace.length - 1; depth >= 0; depth -= 1) {
    let stepRow = 0;
    let stepColumn = 0;
    let previousRow = 0;
    let previousColumn = 0;
    if (depth > 0) {
      const previous = trace[depth - 1];
      const at = (diagonal: number): number =>
        previous?.[diagonal + depth - 1] ?? 0;
      const diagonal = row - column;
      const fromDown =
        diagonal === -depth ||
        (diagonal !== depth && at(diagonal - 1) < at(diagonal + 1));
      const previousDiagonal = fromDown ? diagonal + 1 : diagonal - 1;
      previousRow = at(previousDiagonal);
      previousColumn = previousRow - previousDiagonal;
      stepRow = fromDown ? previousRow : previousRow + 1;
      stepColumn = fromDown ? previousColumn + 1 : previousColumn;
    }
    while (row > stepRow && column > stepColumn) {
      row -= 1;
      column -= 1;
      matches.push(column, row);
    }
    row = previousRow;
    column = previousColumn;
  }
  return matches.reverse();
}

export function diffBlocks<T extends object | string>(
  base: readonly T[],
  other: readonly T[],
  same: Same<T>,
): Hunk[] {
  const pair = (row: number, column: number): boolean => {
    const a = base[row];
    const b = other[column];
    return a !== undefined && b !== undefined && same(a, b);
  };
  let prefix = 0;
  while (prefix < base.length && prefix < other.length && pair(prefix, prefix))
    prefix += 1;
  let suffix = 0;
  while (
    suffix < Math.min(base.length, other.length) - prefix &&
    pair(base.length - 1 - suffix, other.length - 1 - suffix)
  ) {
    suffix += 1;
  }
  const rows = base.length - prefix - suffix;
  const columns = other.length - prefix - suffix;
  if (rows === 0 && columns === 0) return [];
  const whole = [
    {
      baseFrom: prefix,
      baseTo: prefix + rows,
      otherFrom: prefix,
      otherTo: prefix + columns,
    },
  ];
  if (rows === 0 || columns === 0) return whole;
  const trace = shortestTrace(rows, columns, (row, column) =>
    pair(prefix + row, prefix + column),
  );
  if (trace === null) return whole;
  const matches = [...matchesFromTrace(trace, rows, columns), rows, columns];
  const hunks: Hunk[] = [];
  let row = 0;
  let column = 0;
  for (let index = 0; index < matches.length; index += 2) {
    const matchRow = matches[index] ?? rows;
    const matchColumn = matches[index + 1] ?? columns;
    if (matchRow > row || matchColumn > column) {
      hunks.push({
        baseFrom: prefix + row,
        baseTo: prefix + matchRow,
        otherFrom: prefix + column,
        otherTo: prefix + matchColumn,
      });
    }
    row = matchRow + 1;
    column = matchColumn + 1;
  }
  return hunks;
}
