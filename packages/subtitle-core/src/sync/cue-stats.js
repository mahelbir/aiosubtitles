import {isNil, median as medianOf} from 'es-toolkit';

export const median = values => {
  const presentValues = values.filter(value => !isNil(value));
  return presentValues.length > 0 ? medianOf(presentValues) : null;
};

const linearQuantile = (orderedValues, share) => {
  const position = share * (orderedValues.length - 1);
  const lowIndex = Math.trunc(position);
  const highIndex = Math.min(lowIndex + 1, orderedValues.length - 1);
  return (
    orderedValues[lowIndex] +
    (orderedValues[highIndex] - orderedValues[lowIndex]) * (position - lowIndex)
  );
};

export const quantile = (values, share) => {
  const invalidValues = values.filter(value => !Number.isFinite(value));
  if (invalidValues.length > 0) {
    throw new RangeError(
      `Quantile takes finite numbers only, got ${invalidValues.map(String).join(', ')}.`,
    );
  }
  return values.length > 0
    ? linearQuantile(
        values.toSorted((left, right) => left - right),
        share,
      )
    : null;
};

export const ratio = (part, whole) => (whole > 0 ? part / whole : 0);
