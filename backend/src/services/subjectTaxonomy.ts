export type CanonicalSubject = 'Physics' | 'Chemistry' | 'Mathematics' | 'Biology';

export const SUBJECT_SUBCATEGORIES: Record<CanonicalSubject, string[]> = {
  Physics: [
    'Mechanics',
    'Heat & Thermodynamics',
    'Waves & Optics',
    'Electromagnetism',
    'Modern Physics & Electronics',
  ],
  Chemistry: [
    'Physical Chemistry',
    'Inorganic Chemistry',
    'Organic Chemistry',
  ],
  Mathematics: [
    'Algebra',
    'Trigonometry & Coordinate Geometry',
    'Calculus',
    'Vectors & 3D Geometry',
    'Statistics & Probability',
  ],
  Biology: [
    'Diversity & Cell Biology',
    'Plant Physiology & Reproduction',
    'Human Physiology & Reproduction',
    'Genetics & Biotechnology',
    'Ecology & Environment',
  ],
};

const SUBCATEGORY_RULES: Record<CanonicalSubject, Array<{ subcategory: string; keywords: RegExp }>> = {
  Chemistry: [
    {
      subcategory: 'Physical Chemistry',
      keywords: /\b(mole|basic concepts|atomic structure|states of matter|gaseous|liquid|solid state|thermodynamics|thermochemistry|equilibrium|ionic|redox|electrochemistry|kinetics|surface chemistry|nuclear|solution|colligative|adsorption|enthalpy|entropy)\b/i,
    },
    {
      subcategory: 'Inorganic Chemistry',
      keywords: /\b(periodic|chemical bonding|molecular structure|vsepr|hybridization|metallurgy|hydrogen|s-?block|p-?block|d-?and-?f|d and f|transition|inner transition|coordination|qualitative|environmental chemistry|group 1[3-8]|group 1|group 2|halogen|noble gas)\b/i,
    },
    {
      subcategory: 'Organic Chemistry',
      keywords: /\b(organic|iupac|isomerism|goc|hydrocarbon|alkane|alkene|alkyne|aromatic|benzene|haloalkane|haloarene|halogen derivative|alcohol|phenol|ether|aldehyde|ketone|carboxylic|amine|diazonium|biomolecule|polymer|chemistry in everyday|stereochemistry|carbonyl|grignard)\b/i,
    },
  ],
  Physics: [
    {
      subcategory: 'Heat & Thermodynamics',
      keywords: /\b(heat|thermal|calorimetry|expansion|conduction|convection|radiation|kinetic theory|ktg|thermodynamics|carnot|entropy|adiabatic|isothermal)\b/i,
    },
    {
      subcategory: 'Waves & Optics',
      keywords: /\b(wave|oscillation|shm|simple harmonic|sound|doppler|superposition|stationary|acoustics|optics|ray|lens|mirror|prism|refraction|reflection|interference|diffraction|polarization|huygens|optical instrument)\b/i,
    },
    {
      subcategory: 'Electromagnetism',
      keywords: /\b(electrostatic|gauss|capacitor|capacitance|electric field|potential|dipole|current electricity|kirchhoff|wheatstone|potentiometer|magnet|magnetic|biot-?savart|ampere|electromagnetic induction|emi|faraday|lenz|alternating current|ac circuit|transformer|inductance|em wave|maxwell)\b/i,
    },
    {
      subcategory: 'Modern Physics & Electronics',
      keywords: /\b(modern physics|dual nature|photoelectric|de broglie|atom|bohr|hydrogen spectrum|nuclei|nuclear|radioactivity|semiconductor|diode|transistor|logic gate|communication|x-?ray)\b/i,
    },
    {
      subcategory: 'Mechanics',
      keywords: /\b(unit|dimension|measurement|error|vector|motion|kinematics|projectile|laws of motion|newton|friction|circular|centripetal|work|energy|power|collision|rotational|moment of inertia|torque|angular|gravitation|kepler|elasticity|stress|strain|fluid|bernoulli|viscosity|surface tension|capillary)\b/i,
    },
  ],
  Mathematics: [
    {
      subcategory: 'Calculus',
      keywords: /\b(function|limit|continuity|differentiability|derivative|differentiation|tangent|normal|maxima|minima|rolle|lagrange|integration|integral|definite|indefinite|area under|differential equation)\b/i,
    },
    {
      subcategory: 'Vectors & 3D Geometry',
      keywords: /\b(vector|dot product|cross product|scalar triple|3d|three dimensional|direction cosine|direction ratio|line and plane|plane in space|skew lines)\b/i,
    },
    {
      subcategory: 'Trigonometry & Coordinate Geometry',
      keywords: /\b(trigonometr|inverse trig|height and distance|straight line|pair of straight|circle|parabola|ellipse|hyperbola|conic|locus|slope)\b/i,
    },
    {
      subcategory: 'Statistics & Probability',
      keywords: /\b(probability|bayes|random variable|binomial distribution|bernoulli|poisson|mean|variance|standard deviation|statistics)\b/i,
    },
    {
      subcategory: 'Algebra',
      keywords: /\b(logic|statement|truth table|set|relation|matrix|matrices|determinant|cramer|quadratic|complex number|sequence|series|ap|gp|hp|permutation|combination|binomial theorem|linear programming|lpp|logarithm)\b/i,
    },
  ],
  Biology: [
    {
      subcategory: 'Diversity & Cell Biology',
      keywords: /\b(living world|systematics|taxonomy|classification|kingdom|monera|protista|fungi|plantae|animalia|virus|cell|organelle|mitochondria|biomolecule|enzyme|cell cycle|mitosis|meiosis)\b/i,
    },
    {
      subcategory: 'Plant Physiology & Reproduction',
      keywords: /\b(plant|photosynthesis|c3|c4|respiration in plants|glycolysis|krebs|growth regulator|auxin|gibberellin|morphology of flowering|anatomy of flowering|water relation|mineral nutrition|reproduction in lower and higher plants|pollination|angiosperm|seed)\b/i,
    },
    {
      subcategory: 'Human Physiology & Reproduction',
      keywords: /\b(human|digestion|absorption|breathing|respiratory|circulation|heart|ecg|excretion|nephron|kidney|locomotion|muscle|skeletal|neural|brain|synapse|eye|ear|endocrine|hormone|reproduction|gametogenesis|embryo|contraception|health and disease|immunity|aids|cancer)\b/i,
    },
    {
      subcategory: 'Genetics & Biotechnology',
      keywords: /\b(inheritance|mendel|linkage|crossing over|chromosomal|molecular basis|dna|rna|replication|transcription|translation|lac operon|genetic code|evolution|darwin|hardy-?weinberg|biotechnology|recombinant|pcr|plasmid|crispr|transgenic|enhancement of food)\b/i,
    },
    {
      subcategory: 'Ecology & Environment',
      keywords: /\b(ecology|organism|population|ecosystem|food chain|productivity|succession|biodiversity|conservation|red data|pollution|greenhouse|ozone|environmental)\b/i,
    },
  ],
};

/**
 * Classifies a Question Bank or Chapter into a subject subcategory using explicit rules.
 */
export function classifySubcategory(
  subject: string,
  titleOrFile: string = '',
  chapterHints: string[] = []
): string {
  const canonical = (subject in SUBJECT_SUBCATEGORIES ? subject : 'Physics') as CanonicalSubject;
  const searchSpace = `${titleOrFile} ${chapterHints.join(' ')}`.trim();

  for (const rule of SUBCATEGORY_RULES[canonical]) {
    if (rule.keywords.test(searchSpace)) {
      return rule.subcategory;
    }
  }

  return SUBJECT_SUBCATEGORIES[canonical][0];
}
