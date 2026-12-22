// Reference objects the recipe system must keep drawing correctly. Each one is a recipe as the AI would write it,
// read from a real photo or diagram. The first is the floating L-shaped staircase that used to come out as four plain boxes.
export const FLOATING_L_STAIR = {
  name: 'Floating mono-stringer L staircase (oak treads, glass)',
  layout: {
    source: 'Reference gallery',
    title: 'Floating L staircase',
    arrangement: 'composed',
    overall: { width: 108, height: 132, depth: 126, unit: 'in' },
    parts: [{
      label: 'Floating L-shaped staircase', kind: 'stair', width: 108, height: 132, depth: 126, unit: 'in', quantity: 1, inQuote: true,
      construct: {
        template: 'stair', unit: 'in', shape: 'l_left', risers: 16, lowerRisers: 8, rise: 132, riser: 8.25, width: 42, run: 10, treadThickness: 3.5,
        landing: 42, stringer: 'steel', stringerWidth: 6, stringerDepth: 10, rail: 'glass', railHeight: 42, treadMaterial: 'wood',
        shapeConfirmed: true, who: { treads: 'build', stringer: 'supplied', rail: 'supplied' },
      },
    }],
    issues: [],
  },
  expect: { minSolids: 20, role: ['tread', 'landing', 'stringer', 'glass'] },
};
export const GALLERY = [FLOATING_L_STAIR];

// What the AI actually read from the user's second staircase (straight side-elevation diagram + a photo that turns). Unconfirmed.
export const STRAIGHT_FIRST_READING = {
  source: 'Reference gallery', title: 'Floating mono-stringer staircase', arrangement: 'composed',
  overall: { width: 172, height: 126, depth: 42, unit: 'in' },
  parts: [{
    label: 'Floating Mono-Stringer Staircase', kind: 'stair', width: 172, height: 126, depth: 42, unit: 'in', quantity: 1, inQuote: true,
    construct: { template: 'stair', unit: 'in', risers: 17, riser: 7.4, rise: 126, run: 10.5, width: 42, treadThickness: 3.5, shape: 'straight', stringer: 'steel', stringerWidth: 10, stringerDepth: 6, rail: 'glass', railHeight: 36, topGuard: 42, who: { treads: 'build', stringer: 'supplied', rail: 'supplied' } },
  }],
  issues: [],
};
