/** Drawing angles are degrees. Convert at the boundary with trigonometry and shader math. */
export const radians = (value: number): number => value * (Math.PI / 180);
export const degrees = (value: number): number => value * (180 / Math.PI);
