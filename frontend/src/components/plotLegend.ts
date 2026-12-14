/**
 * Legend on one line above the plot area, left-aligned (#97 follow-up).
 *
 * It used to sit inside the plot (top left), so the plot never changed size, but it covered the start of the curves and the
 * tallest bars. Above the plot Plotly takes its height from the chart (about one line, more if it wraps) and the data stay
 * clear. The mode bar sits at the right of the same strip.
 */
export const LEGEND_TOP = {
  orientation: 'h', x: 0, xanchor: 'left', y: 1.01, yanchor: 'bottom',
  font: { size: 10, color: '#8ab4c9' },
  bgcolor: 'rgba(0,0,0,0)',
} as const
