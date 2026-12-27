export type ChartTable = Readonly<{
  caption: string;
  headers: readonly string[];
  rows: readonly (readonly string[])[];
}>;

/** A chart's figures as a table, for people who cannot see the plot. */
export function ChartData({ table }: { table: ChartTable }) {
  return (
    // A table ignores its own size, so the wrapper hides it.
    <div className="sr-only">
      <table>
        <caption>{table.caption}</caption>
        <thead>
          <tr>
            {table.headers.map((header) => (
              <th key={header}>{header}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {table.rows.map((row, i) => (
            <tr key={i}>
              {row.map((cell, j) => (
                <td key={j}>{cell}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
