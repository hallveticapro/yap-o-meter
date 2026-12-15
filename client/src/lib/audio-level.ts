export function averageMagnitude(frequencyData: Uint8Array): number {
  if (frequencyData.length === 0) return 0;
  let sum = 0;
  for (let i = 0; i < frequencyData.length; i++) sum += frequencyData[i];
  return sum / frequencyData.length;
}

export function magnitudeGain(sensitivity: number) {
  const setting = Number.isFinite(sensitivity) ? Math.min(10, Math.max(1, sensitivity)) : 5;
  return (300 / 255) * Math.pow(setting / 5, 1.5);
}

export function maximumLevel(sensitivity: number) {
  return Math.round(Math.min(100, 255 * magnitudeGain(sensitivity)));
}

export function calculateVolumeLevel(frequencyData: Uint8Array, sensitivity: number): number {
  return Math.min(100, averageMagnitude(frequencyData) * magnitudeGain(sensitivity));
}
