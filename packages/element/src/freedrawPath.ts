import { getStroke, type StrokeOptions } from "perfect-freehand";

import easingsFunctions from "./easingFunctions";

import type { ExcalidrawFreeDrawElement } from "./types";

const med = (a: number[], b: number[]) => [
  (a[0] + b[0]) / 2,
  (a[1] + b[1]) / 2,
];
const TO_FIXED_PRECISION = /(\s?[A-Z]?,?-?[0-9]*\.[0-9]{0,2})(([0-9]|e|-)*)/g;

export const getFreedrawOutlinePoints = (
  element: ExcalidrawFreeDrawElement,
): [number, number][] => {
  const inputPoints = element.simulatePressure
    ? element.points
    : element.points.length
    ? element.points.map(([x, y], i) => [x, y, element.pressures[i]])
    : [[0, 0, 0.5]];

  const customOptions = element.customData?.strokeOptions?.options;
  const options: StrokeOptions = customOptions
    ? {
        ...customOptions,
        simulatePressure:
          customOptions.simulatePressure ?? element.simulatePressure,
        size: element.strokeWidth * 4.25,
        last: true,
        easing: easingsFunctions[customOptions.easing] ?? ((t) => t),
        ...(customOptions.start?.easing
          ? {
              start: {
                ...customOptions.start,
                easing:
                  easingsFunctions[customOptions.start.easing] ?? ((t) => t),
              },
            }
          : { start: customOptions.start }),
        ...(customOptions.end?.easing
          ? {
              end: {
                ...customOptions.end,
                easing:
                  easingsFunctions[customOptions.end.easing] ?? ((t) => t),
              },
            }
          : { end: customOptions.end }),
      }
    : {
        simulatePressure: element.simulatePressure,
        size: element.strokeWidth * 4.25,
        thinning: 0.6,
        smoothing: 0.5,
        streamline: 0.5,
        easing: easingsFunctions.easeOutSine,
        last: true,
      };

  return getStroke(inputPoints as number[][], options) as [number, number][];
};

export const getSvgPathFromStroke = (points: number[][]): string => {
  if (!points.length) {
    return "";
  }
  const max = points.length - 1;
  return points
    .reduce(
      (acc, point, i, arr) => {
        if (i === max) {
          acc.push(point, med(point, arr[0]), "L", arr[0], "Z");
        } else {
          acc.push(point, med(point, arr[i + 1]));
        }
        return acc;
      },
      ["M", points[0], "Q"],
    )
    .join(" ")
    .replace(TO_FIXED_PRECISION, "$1");
};

/**
 * Replays the pen exactly, the way ink apps draw it: one round-capped
 * capsule per segment. Every capsule winds the same way, so the default
 * nonzero fill unions them into a line with round joins and caps.
 * perfect-freehand would drop the start and end of short strokes and break
 * up sharp turns, which distorts small handwriting.
 */ //itonox
const getCenterlineSvgPath = (element: ExcalidrawFreeDrawElement): string => {
  const radius = (element.strokeWidth * 4.25) / 2;
  const n = (value: number) => Math.round(value * 100) / 100;
  const r = n(radius);
  const [first] = element.points;
  if (!first || !(radius > 0)) {
    return "";
  }
  let path = "";
  for (let index = 1; index < element.points.length; index++) {
    const [x0, y0] = element.points[index - 1];
    const [x1, y1] = element.points[index];
    const length = Math.hypot(x1 - x0, y1 - y0);
    if (length < 1e-6) {
      continue;
    }
    const nx = (-(y1 - y0) / length) * radius;
    const ny = ((x1 - x0) / length) * radius;
    path +=
      `M${n(x0 + nx)} ${n(y0 + ny)}L${n(x1 + nx)} ${n(y1 + ny)}` +
      `A${r} ${r} 0 0 0 ${n(x1 - nx)} ${n(y1 - ny)}` +
      `L${n(x0 - nx)} ${n(y0 - ny)}` +
      `A${r} ${r} 0 0 0 ${n(x0 + nx)} ${n(y0 + ny)}Z`;
  }
  if (path) {
    return path;
  }
  const [x, y] = first;
  return (
    `M${n(x + radius)} ${n(y)}A${r} ${r} 0 1 0 ${n(x - radius)} ${n(y)}` +
    `A${r} ${r} 0 1 0 ${n(x + radius)} ${n(y)}Z`
  );
};

export const getFreeDrawSvgPath = (
  element: ExcalidrawFreeDrawElement,
): string =>
  element.customData?.strokeOptions?.centerline //itonox
    ? getCenterlineSvgPath(element)
    : getSvgPathFromStroke(getFreedrawOutlinePoints(element));
