// Demo price list. Every price here is invented.
// Prices are CAD per sheet. To load a newer list: edit the rows, change `date`, and run `pnpm test`
// Demo price list. Every price here is invented.
//
// Each section: { id, label, tags, size: [width, height] in inches, sizeStated, rows }.
//   label      words that go in the product name (so the normal match rules see "plywood" / "MDF" etc.)
//   tags       extra search words for the matcher (species, grade family, use)
//   sizeStated true when the list prints the sheet size for that section; otherwise 4 x 8 ft is ASSUMED
//              (and every quote line that uses it carries a "confirm sheet size" flag)
// Each row: [description as printed, price | null when marked O/S, { size?, stated?, note? }?]
//   size/stated on a row override the section (stated: the list prints that row's own size).
export const sampleLumber = {
  id: "sample-lumber-price-list",
  supplier: "Sample Lumber",
  region: "Sampletown, BC",
  address: "1 Example Road, Sampletown, BC",
  phone: "(555) 010-0000",
  email: "info@example.com",
  url: "https://example.com/",
  date: "2026-12-03",
  currency: "CAD",
  sections: [
    // ---- Page 1: birch ----
    { id: "birch", label: "Birch plywood", tags: "birch", size: [48, 96], sizeStated: false, rows: [
      ["3mm B4 Import", 21.00], ["5.2mm C2 Import", 23.00], ["5.2mm B4 Import", 33.00], ["9mm C2 Import", 30.00],
      ["12mm C2 Import", 50.00], ["12mm C2 Premcore Light", 57.00], ["16mm C2 Premcore Import", 44.00],
      ["18mm C2 White Import", 66.00], ["19mm B2 Premium", 54.00], ["25mm C2 Import", 85.00],
    ] },
    { id: "all-birch", label: "All-birch plywood", tags: "birch all birch", size: [48, 96], sizeStated: true, rows: [
      ["3mm BB/BB Interior", 22.00], ["6mm B/BB Exterior", 46.00], ["6mm BB/BB Interior", 50.00], ["9mm B/BB Exterior", 105.00],
      ["12mm B/BB", 77.00], ["15mm B/BB", 96.00], ["18mm B/BB", 154.00], ["18mm BB/BB", 158.00],
    ] },
    { id: "baltic", label: "Baltic birch plywood", tags: "birch baltic russian", size: [60, 60], sizeStated: true, rows: [
      ["15mm Russian BB/BB", 113.00],
    ] },
    { id: "prefinished-birch", label: "Prefinished birch plywood", tags: "birch prefinished uv", size: [48, 96], sizeStated: false, rows: [
      ["5mm C2 UV-1 Import", 33.00], ["9mm C2 UV-1 Import", 76.00], ["12mm C2 UV-2 ElementPly Premium", 48.00],
      ["12mm C2 UV-2 Dragon", 84.00], ["16mm B2 UV-2 Premium", 70.00], ["16mm C2 UV-2 Dragon", 62.00], ["19mm C2 UV-2 Regular", 59.00],
    ] },

    // ---- Page 2: veneered panels by species ----
    { id: "alder", label: "Alder veneer plywood", tags: "alder veneer", size: [48, 96], sizeStated: false, rows: [
      ["9mm C2 Knotty (fibreboard core)", 27.00], ["19mm A1 PS veneer core", 222.00], ["19mm Rustic veneer core", 134.00], ["3/4\" veneer core Shop", 138.00],
    ] },
    { id: "ash", label: "Ash veneer plywood", tags: "ash veneer", size: [48, 96], sizeStated: false, rows: [
      ["19mm A1 PS veneer core", 181.00], ["1\" A1 Quartered (fibreboard core) Shop", 66.00],
    ] },
    { id: "cherry", label: "Cherry veneer plywood", tags: "cherry veneer", size: [48, 96], sizeStated: false, rows: [
      ["12mm A4 Dragon", 125.00], ["1/2\" A4 particleboard core", 45.00, { size: [60, 108] }],
      ["3/4\" A1 Flat-sliced Jatoba (Brazilian cherry)", 70.00],
    ] },
    { id: "hickory", label: "Hickory Calico veneer plywood", tags: "hickory calico veneer", size: [48, 96], sizeStated: false, rows: [
      ["5.2mm BB FC (fibreboard core)", 59.00], ["5.2mm G1S veneer core", 53.00], ["5.2mm A1 Dragon (fibreboard core)", 75.00],
      ["1/2\" A4 particleboard core", 55.00, { size: [60, 108] }], ["3/4\" veneer core Shop", 150.00], ["19mm A1 #1", 142.00],
    ] },
    { id: "mahogany", label: "Mahogany veneer plywood", tags: "mahogany veneer", size: [48, 96], sizeStated: false, rows: [
      ["2.7mm Chinese", 11.00], ["2.7mm Malaysian", 20.00], ["5.2mm Chinese", 20.00], ["5.2mm Indonesian", 22.00],
      ["5mm Flexform long (bendable)", 39.00], ["5mm Flexform short (bendable)", 37.00], ["8mm Flexform short (bendable)", 66.00],
      ["1/2\" A4 particleboard core", 73.00, { size: [60, 108] }],
    ] },
    { id: "okoume", label: "Okoume Lite-Ply plywood", tags: "okoume lite", size: [48.5, 96.5], sizeStated: true, rows: [
      ["9mm veneer core", 36.00], ["12mm veneer core", 72.00], ["15mm veneer core", 48.00], ["18mm veneer core", 68.00],
    ] },
    { id: "maple", label: "Maple veneer plywood", tags: "maple veneer", size: [48, 96], sizeStated: false, rows: [
      ["5.2mm veneer core Shop", 31.00, { stated: true }], ["5.2mm A1 WPF (fibreboard core)", 56.00],
      ["1/2\" A4 particleboard core", 63.00, { size: [60, 108] }], ["12mm C2 White Imp.", 44.00], ["18mm B2 White Imp.", 109.00],
      ["3/4\" MPX CF2S veneer core", 86.00],
    ] },
    { id: "pine", label: "Pine veneer plywood", tags: "pine veneer", size: [48, 96], sizeStated: false, rows: [
      ["1/4\" B4 Knotty (fibreboard core)", 81.00], ["3/4\" A1 Clear veneer core Shop", 127.00],
    ] },
    { id: "red-oak", label: "Red oak veneer plywood", tags: "red oak oak veneer", size: [48, 96], sizeStated: false, rows: [
      ["2.7mm A4 PS veneer core", 28.00], ["5.2mm A4 Rift Imp. veneer core", 47.00], ["5.2mm A4 PS Imp. veneer core", 45.00],
      ["12mm B2 PS veneer core", 66.00], ["18mm A2 PS veneer core", 94.00], ["3/4\" A1 PS Dom. veneer core", 155.00],
    ] },
    { id: "sapele", label: "Quartered sapele veneer plywood", tags: "sapele quartered veneer", size: [48, 96], sizeStated: true, rows: [
      ["3mm A4 veneer core", 41.00, { size: [48, 120] }], ["5.2mm A4 veneer core", 31.00],
    ] },
    { id: "wenge", label: "Wenge veneer plywood", tags: "wenge veneer", size: [48, 96], sizeStated: false, rows: [
      ["18mm A1 Import", 149.00],
    ] },
    { id: "walnut", label: "Walnut veneer plywood", tags: "walnut veneer", size: [48, 96], sizeStated: false, rows: [
      ["5.2mm A1 (fibreboard core) (0.3)", 88.00], ["12mm A1 PS veneer core", 179.00],
    ] },
    { id: "white-oak-fs", label: "White oak flat-sliced veneer plywood", tags: "white oak oak flat sliced veneer", size: [48, 96], sizeStated: false, rows: [
      ["5.2mm A1 (fibreboard core) Shop", 58.00], ["5.2mm A1 (fibreboard core) #1", 169.00], ["12mm A1 veneer core #1", 159.00], ["1\" TFL particleboard core", 67.00],
    ] },
    { id: "white-oak-rift", label: "White oak rift-cut veneer plywood", tags: "white oak oak rift veneer", size: [48, 96], sizeStated: false, rows: [
      ["5.2mm blonde (fibreboard core)", 48.00], ["5.2mm A1 blonde (fibreboard core)", 82.00], ["5.2mm A1 (fibreboard core)", 109.00],
      ["Paperback veneer", 179.00, { stated: true, note: "Paperback veneer sheet; thickness not printed on the list." }],
    ] },
    { id: "panelling-mdf", label: "Grooved MDF panelling", tags: "mdf panelling paneling grooved", size: [48, 96], sizeStated: false, rows: [
      ["3/16\" 1.5\" o/c", 39.00], ["3/16\" 3.0\" o/c", 37.00],
    ] },

    // ---- Page 3: melamine, MDF, HDO/MDO, speciality ----
    { id: "white-melamine", label: "White melamine panel", tags: "white melamine particleboard", size: [48, 96], sizeStated: false, rows: [
      ["1/2\"", 33.00], ["12mm Plycore", 69.00], ["5/8\"", 39.00], ["16mm Plycore", 61.00],
      ["5/8\" x 12\" x 96\" edge-banded one side shelf", 12.00, { size: [12, 96] }], ["3/4\"", 69.00], ["19mm Plycore", 59.00],
    ] },
    { id: "black-melamine", label: "Black melamine panel", tags: "black melamine particleboard", size: [48, 96], sizeStated: false, rows: [
      ["5/8\" particleboard core", 66.00],
    ] },
    { id: "melamine", label: "Coloured melamine panel", tags: "melamine cream grey gray maple", size: [48, 96], sizeStated: false, rows: [
      ["1/2\" Cream 2 side", 32.00], ["5/8\" Dark Grey", 39.00], ["1/2\" HR Maple", 64.00], ["5/8\" HR Maple", 78.00], ["16mm Orion Grey Ply", 58.00],
    ] },
    { id: "paneling", label: "Decorative wall paneling", tags: "paneling panelling wall", size: [48, 96], sizeStated: true, rows: [
      ["2.7mm Vinyl #1", 25.00], ["1/4\" Grey Homesteader", 38.00], ["1/4\" A.W. Homesteader", 53.00], ["1/4\" Caribou Oak", 55.00],
      ["3/16\" Sunrise Oak 2\" o/c", 32.00], ["3/16\" Hacienda Stucco", 33.00],
    ] },
    { id: "plyron", label: "Plyron panel", tags: "plyron", size: [48, 96], sizeStated: false, rows: [
      ["1/2\" Shop", 43.00], ["5/8\" Shop", 38.00], ["3/4\" Shop", 62.00], ["3/4\" G1S", 145.00], ["1-1/4\" B", 71.00],
    ] },
    { id: "osb-textured", label: "Textured OSB siding panel", tags: "osb siding textured", size: [48, 96], sizeStated: false, rows: [
      ["8mm 8\" o/c Shop SL", 29.00],
    ] },
    { id: "siding-plain", label: "Plywood siding panel (no groove)", tags: "siding fir", size: [48, 96], sizeStated: true, rows: [
      ["15/32\" HW SE", 62.00], ["11/32\" Fir SL", 38.00], ["5/8\" Fir SL", 83.00, { size: [48, 120] }],
    ] },
    { id: "siding-groove", label: "Plywood siding panel (grooved ship lap)", tags: "siding fir grooved", size: [48, 96], sizeStated: true, rows: [
      ["3/8\" Chalet Natural 8\" o/c", 55.00, { stated: false }], ["3/8\" Chalet Taupe 8\" o/c", 65.00, { stated: false }],
      ["5/8\" Fir RBB", 66.00], ["5/8\" Fir 8\" o/c", 83.00, { size: [48, 120] }],
    ] },
    { id: "mdf", label: "MDF sheet", tags: "mdf medium density fibreboard", size: [48, 96], sizeStated: true, rows: [
      ["3mm N.P.", 18.00], ["3mm Plum Creek", 12.00], ["3.4mm Shop", 13.00], ["5.2mm N.P.", 29.00],
      ["6mm RW", 21.00, { size: [61, 97] }], ["3/8\" RW Thai", 40.00], ["1/2\" RW Thai", 39.00], ["1/2\" Medex", 39.00, { size: [61, 97] }],
      ["16mm RW Thai", 36.00], ["3/4\" WestFraser", 49.00], ["1\" RW Thai", 59.00], ["1\" Ranger", 84.00],
    ] },
    { id: "hardboard", label: "Hardboard sheet", tags: "hardboard hb masonite fibrex dry erase whiteboard", size: [48, 96], sizeStated: false, rows: [
      ["3mm Black Fibrex", 20.00], ["3mm White HB Shop", 9.00], ["3/16\" Dry-Erase", 47.00], ["5.2mm H.B. Std.", 18.00],
    ] },
    { id: "mdf-fr", label: "Fire-rated MDF panel", tags: "mdf fire rated fr", size: [11.75, 97], sizeStated: true, rows: [
      ["11/16\" F.R. MDF", 9.00, { note: "Narrow 11-3/4\" x 97\" board, not a full sheet." }],
    ] },
    { id: "mdf-superlite", label: "Super Lite MDF sheet", tags: "mdf super lite lightweight", size: [49, 97], sizeStated: true, rows: [
      ["12mm", 32.00], ["15mm", 35.00], ["18mm", 52.00],
    ] },
    { id: "hdf", label: "White HDF sheet", tags: "hdf high density fibreboard white", size: [48, 96], sizeStated: false, rows: [
      ["3mm White", 13.00], ["5mm White", 35.00],
    ] },
    { id: "slatwall", label: "Slatwall MDF panel", tags: "mdf slatwall", size: [48, 96], sizeStated: false, rows: [
      ["3/4\" Dove Grey", 90.00],
    ] },
    { id: "donnacona", label: "Donnacona siding panel", tags: "donnacona siding", size: [48, 96], sizeStated: false, rows: [
      ["7/16\" natural", 16.00], ["7/16\" PrimeCoat", 28.00],
    ] },
    { id: "osb", label: "OSB sheet", tags: "osb oriented strand board", size: [48, 96], sizeStated: false, rows: [
      ["7/16\" #1", 16.00],
    ] },
    { id: "hdo", label: "HDO overlay plywood", tags: "hdo overlay concrete form", size: [48, 96], sizeStated: false, rows: [
      ["3/8\" 100/30 #1", 47.00], ["1/2\" SYM Steel 1S", 47.00], ["1/2\" Shop", 65.00], ["11/16\" Classic 1S", 112.00],
      ["3/4\" Tuf-Tred Shop", 82.00], ["1-1/8\" Blows", 83.00],
    ] },
    { id: "mdo1", label: "MDO overlay plywood (1 side)", tags: "mdo overlay sign paint", size: [48, 96], sizeStated: false, rows: [
      ["3/8\" Factory", 24.00], ["3/4\" Basic", 46.00], ["1\" Dunnage", 70.00],
    ] },
    { id: "mdo2", label: "MDO overlay plywood (2 sides)", tags: "mdo overlay sign paint", size: [48, 96], sizeStated: false, rows: [
      ["1/2\" Factory", 35.00], ["3/4\" Bmatte G1S", 101.00], ["1\" G1S", 89.00],
      ["1-1/8\" Industrial", 36.00, { size: [24, 96], note: "Printed as \"2x8 Industrial\" on the list; confirm the size." }],
    ] },
    { id: "primed", label: "Primed two-sided plywood", tags: "primed paint", size: [48, 96], sizeStated: false, rows: [
      ["3/4\" G1S", 147.00],
    ] },
    { id: "hexa", label: "Hexa-Ply plywood", tags: "hexa ply eucalyptus non slip", size: [48, 96], sizeStated: false, rows: [
      ["6mm Euca Core", 53.00], ["9mm Euca Core", 47.00], ["12mm Euca Core", 83.00], ["18mm Euca-Pop", 71.00],
    ] },

    // ---- Page 4: fir sheathing and speciality plywood ----
    { id: "degrade", label: "Degrade Douglas fir sheathing plywood", tags: "fir douglas sheathing degrade", size: [48, 96], sizeStated: false, rows: [
      ["7.5mm", 23.00], ["3/8\"", 29.00], ["1/2\"", 33.00], ["5/8\"", 39.00], ["3/4\"", 40.00],
    ] },
    { id: "standard", label: "Standard Douglas fir sheathing plywood", tags: "fir douglas sheathing standard ccx", size: [48, 96], sizeStated: false, rows: [
      ["3/8\"", 21.00], ["1/2\"", 24.00], ["5/8\"", 46.00], ["3/4\"", 50.00], ["1\" CCX", 91.00], ["1\"", 73.00],
    ] },
    { id: "fir-tg", label: "Fir tongue-and-groove plywood", tags: "fir douglas tongue groove subfloor", size: [48, 96], sizeStated: false, rows: [
      ["5/8\" Select Richply", 36.00], ["3/4\" Select W.F.", 63.00],
    ] },
    { id: "fire-rated", label: "Fire-rated fire retardant plywood", tags: "fire rated retardant fir ccx select", size: [48, 96], sizeStated: false, rows: [
      ["1/2\" CCX", 101.00], ["5/8\" CCX", 112.00], ["5/8\" Select", 101.00], ["3/4\" CCX", 122.00], ["3/4\" Select", 119.00],
    ] },
    { id: "pressure-treated", label: "Pressure-treated plywood", tags: "pressure treated cca mca fir", size: [48, 96], sizeStated: false, rows: [
      ["3/8\" CCA", 30.00], ["1/2\" CCA", 43.00], ["5/8\" CCA", 54.00], ["3/4\" MCA", 46.00], ["3/4\" CCA Kiln-dried", 54.00],
    ] },
    { id: "marine-bs1088", label: "Marine plywood BS1088 Tropical-Ply Hydrotek", tags: "marine bs1088 tropical hydrotek", size: [48, 96], sizeStated: false, rows: [
      ["4mm", 42.00], ["6mm", 52.00], ["9mm", 104.00], ["12mm", null], ["15mm", null], ["18mm", 183.00],
    ] },
    { id: "marine-ab", label: "Marine plywood #1 AB fir", tags: "marine fir douglas ab", size: [48, 96], sizeStated: false, rows: [
      ["1/4\" Fir (6mm) AA", 78.00], ["3/8\" Fir (8mm)", 122.00], ["1/2\" Fir (12.5mm)", 154.00], ["5/8\" Fir (16mm)", 174.00],
      ["3/4\" Fir (19mm)", 136.00], ["1\" Fir", 173.00],
    ] },
    { id: "mdf-5x10", label: "Eco-Gold MDF sheet", tags: "mdf eco gold", size: [60, 120], sizeStated: true, rows: [
      ["1/4\" Eco-Gold", 39.00], ["1/2\" Eco-Gold", 74.00], ["5/8\" Eco-Gold", 90.00], ["3/4\" Eco-Gold", 140.00],
      ["3/8\" Eco-Gold", 62.00, { size: [48, 120] }],
    ] },
    { id: "mdf-ultralite", label: "Ultralite MDF sheet", tags: "mdf ultralite lightweight", size: [60, 120], sizeStated: true, rows: [
      ["3/4\" Ultralite", 135.00],
    ] },
    { id: "fir-5x8", label: "Sanded fir plywood", tags: "fir douglas sanded shop", size: [60, 96], sizeStated: true, rows: [
      ["23/32\" Fir Sanded Shop", 129.00],
    ] },
    { id: "plywood-4x10", label: "Plywood", tags: "meranti fir douglas sanded shop", size: [48, 120], sizeStated: true, rows: [
      ["5.2mm Meranti", 46.00], ["5/8\" Sanded Fir Shop", 88.00], ["23.5mm Fir Shop Sanded", 75.00], ["31/32\" Sanded Fir U/L shop", 122.00],
    ] },
    { id: "overlay-4x10", label: "Overlay plywood", tags: "hdo mdo overlay", size: [48, 120], sizeStated: true, rows: [
      ["17.5mm HDO 100/30 (Savona)", 253.00], ["3/4\" HDO Classic 2 sided G1S", 101.00], ["1\" MDO 2 sided 2-step #1", 114.00], ["1-1/8\" HDO 100/30 G1S", 155.00],
    ] },
    { id: "sanded-fir", label: "Sanded fir plywood", tags: "fir douglas sanded", size: [48, 96], sizeStated: true, rows: [
      ["8mm Fir Richflor (with nail grid)", 31.00], ["8mm Fir G1S", 49.00], ["3/8\" Select Fir (9.5mm)", 24.00], ["11mm Fir G1S", 74.00],
      ["12.5mm Fir Select", 46.00], ["5/8\" Select Fir (15.5mm)", 40.00], ["3/4\" Select Fir (18.5mm)", 49.00],
      ["23/32\" Factory Fir", 69.00], ["31/32\" ACX Fir (FSC)", 120.00], ["24mm Fir G1S", 91.00],
    ] },
    { id: "clear-fir", label: "Clear face fir plywood", tags: "fir douglas clear face", size: [48, 96], sizeStated: true, rows: [
      ["11mm Clear Face Fir G1S", 56.00], ["14mm Clear Face Fir G1S", 79.00], ["19mm Clear Face Fir G1S", 156.00],
      ["19mm Clear Face Fir G2S Solid Core", 226.00],
    ] },
  ],
};
