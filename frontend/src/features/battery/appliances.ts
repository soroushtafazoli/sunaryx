import { useState } from 'react';

// Example constant draws in watts. These are never inferred from plant telemetry.
export const appliances = {
  cooling: 2000,
  computer: 500,
  fridge: 200,
  tv: 200,
  lights: 100,
  kettle: 1500,
};
export type Appliance = keyof typeof appliances;
export const applianceIds = Object.keys(appliances) as Appliance[];
const initial = applianceIds.filter((id) => id !== 'kettle');

export function useAppliances() {
  const [selected, setSelected] = useState<Appliance[]>(initial);
  return {
    selected,
    loadKw: selected.reduce((total, id) => total + appliances[id], 0) / 1000,
    toggle: (id: Appliance) =>
      setSelected((previous) =>
        previous.includes(id) ? previous.filter((item) => item !== id) : [...previous, id],
      ),
    reset: () => setSelected(initial),
  };
}
