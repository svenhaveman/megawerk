const COLORS = ['#1a73e8', '#e8710a', '#d01884', '#188038', '#9334e6', '#c5221f', '#007b83', '#b06000'];

/** A stable colour per person, for cursors, avatars and suggestions. */
export const colorFor = (userId: number) => COLORS[userId % COLORS.length];
