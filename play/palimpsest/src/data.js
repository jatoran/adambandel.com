export const VERSION = 1;
export const GRID = { width: 30, height: 26 };
export const DAY_SECONDS = 8;
export const FLOORS = [
  { id: 0, name: 'The foundation', depth: '48 m', label: 'B01', unlock: null },
  { id: 1, name: 'Engineering', depth: '96 m', label: 'B02', unlock: 'microelectronics' },
  { id: 2, name: 'Deep science', depth: '144 m', label: 'B03', unlock: 'robotics' },
  { id: 3, name: 'The frontier', depth: '208 m', label: 'B04', unlock: 'neural' },
];
export const ROOMS = {
  core: { name: 'Founder interface', short: 'INTERFACE', category: 'Research', w: 2, h: 3, cost: 0, upkeep: 0, power: 0, cooling: 0, color: '#77c6b0', floor: '#45766d', description: 'Your connection to the future. The central lift links every level.', icon: 'terminal', buildDays: 0 },
  lab: { name: 'Research laboratory', short: 'RESEARCH LAB', category: 'Research', w: 5, h: 4, cost: 14000, upkeep: 160, power: 8, cooling: 4, slots: 5, color: '#a6cfbd', floor: '#719888', description: 'Five scientist workstations. Converts future knowledge into experimental evidence.', icon: 'microscope', buildDays: 2 },
  workshop: { name: 'Prototype workshop', short: 'PROTOTYPING', category: 'Research', w: 4, h: 4, cost: 11000, upkeep: 140, power: 10, cooling: 3, slots: 4, color: '#cfaa78', floor: '#9c825e', description: 'Four engineering stations. Fabricates the equipment that 1990 cannot supply.', icon: 'bench', buildDays: 2 },
  server: { name: 'Compute archive', short: 'COMPUTE ARCHIVE', category: 'Research', w: 3, h: 4, cost: 18000, upkeep: 180, power: 14, cooling: 10, color: '#9db1d5', floor: '#677b98', description: 'Stores experimental data and trains local models. Required for machine learning.', icon: 'server', buildDays: 3, unlock: 'microelectronics' },
  cleanroom: { name: 'Fabrication cleanroom', short: 'CLEANROOM', category: 'Research', w: 5, h: 4, cost: 24000, upkeep: 200, power: 12, cooling: 8, color: '#b5dbd1', floor: '#89ada0', description: 'Precision fabrication for advanced materials and semiconductor devices.', icon: 'tank', buildDays: 3, unlock: 'microelectronics' },
  robotics: { name: 'Robotics laboratory', short: 'ROBOTICS', category: 'Research', w: 4, h: 4, cost: 28000, upkeep: 200, power: 12, cooling: 6, color: '#dfb77b', floor: '#aa8760', description: 'Test cells for autonomous machines. Brings your research into the physical world.', icon: 'robot', buildDays: 3, unlock: 'automation' },
  neural: { name: 'Independent intelligence', short: 'NEURAL CORE', category: 'Research', w: 5, h: 5, cost: 68000, upkeep: 350, power: 24, cooling: 18, color: '#bdb0d2', floor: '#8a7e9c', description: 'The institution learns to think without its founder. Required for the final program.', icon: 'crystal', buildDays: 5, unlock: 'neural' },
  housing: { name: 'Residential suites', short: 'RESIDENCES', category: 'Living', w: 5, h: 4, cost: 9500, upkeep: 120, power: 4, cooling: 1, beds: 18, color: '#d5b58a', floor: '#a58e70', description: 'Comfortable homes for eighteen residents. A good life is the baseline.', icon: 'bed', buildDays: 2 },
  commons: { name: 'Commons & café', short: 'THE COMMONS', category: 'Living', w: 4, h: 3, cost: 7500, upkeep: 100, power: 3, cooling: 1, amenity: 18, color: '#d8a581', floor: '#a78165', description: 'Meals, conversations and a place to belong. Serves eighteen residents.', icon: 'table', buildDays: 1 },
  garden: { name: 'Subterranean garden', short: 'WINTER GARDEN', category: 'Living', w: 3, h: 3, cost: 6000, upkeep: 70, power: 2, cooling: 0, amenity: 12, color: '#9fb888', floor: '#6c895d', description: 'A little daylight underground. Improves morale and the appeal of campus life.', icon: 'plant', buildDays: 1 },
  academy: { name: 'Institute academy', short: 'THE ACADEMY', category: 'Living', w: 4, h: 3, cost: 13000, upkeep: 110, power: 4, cooling: 1, color: '#c7b390', floor: '#968a70', description: 'Trains scholars into scientists. Mentorship improves the whole research team.', icon: 'bookcase', buildDays: 2 },
  generator: { name: 'Power station', short: 'POWER STATION', category: 'Infrastructure', w: 3, h: 3, cost: 8000, upkeep: 120, power: -55, cooling: 3, color: '#d1aa6d', floor: '#918265', description: 'Reliable generation. Supplies 55 MW to the campus utility grid.', icon: 'reactor', buildDays: 1 },
  cooling: { name: 'Cooling plant', short: 'COOLING PLANT', category: 'Infrastructure', w: 3, h: 3, cost: 7000, upkeep: 90, power: 4, cooling: -45, color: '#9bbfca', floor: '#688e96', description: 'Removes 45 units of waste heat. Shared across connected floors.', icon: 'cooler', buildDays: 1 },
  security: { name: 'Security office', short: 'SECURITY', category: 'Infrastructure', w: 3, h: 3, cost: 10000, upkeep: 130, power: 3, cooling: 1, color: '#a5b6bb', floor: '#74898a', description: 'Compartmentalizes sensitive work and reduces institutional exposure.', icon: 'terminal', buildDays: 1 },
  fusion: { name: 'Advanced energy plant', short: 'ENERGY COMPLEX', category: 'Infrastructure', w: 4, h: 4, cost: 38000, upkeep: 180, power: -180, cooling: 10, color: '#a6d4bc', floor: '#759687', description: 'A future-derived energy system. Generates 180 MW with a small footprint.', icon: 'reactor', buildDays: 4, unlock: 'energy' },
};
export const TECHS = [
  { id: 'compression', name: 'A smaller world', field: 'INFORMATION THEORY', year: 1993, description: 'Future-derived compression algorithms. A small product with an enormous market.', points: 26, cost: 0, prereqs: [], rooms: { lab: 1 }, scientists: 3, engineers: 0, income: 1100, reward: 16000, prestige: 12, unlocks: 'Your first commercial technology', color: '#b6d1a6' },
  { id: 'microelectronics', name: 'Silicon spring', field: 'MICROELECTRONICS', year: 2002, description: 'Design the tools to make the chips that will make everything else possible.', points: 55, cost: 12000, prereqs: ['compression'], rooms: { lab: 1, workshop: 1 }, scientists: 4, engineers: 2, income: 1800, reward: 24000, prestige: 18, unlocks: 'Engineering floor · Cleanroom · Compute archive', color: '#a6c5d1' },
  { id: 'automation', name: 'Hands of tomorrow', field: 'PRECISION AUTOMATION', year: 2008, description: 'Machine vision and precision control turn prototypes into reproducible processes.', points: 78, cost: 18000, prereqs: ['microelectronics'], rooms: { lab: 1, workshop: 1, cleanroom: 1 }, scientists: 5, engineers: 3, income: 2000, reward: 32000, prestige: 20, unlocks: 'Robotics laboratory · Faster construction', color: '#dbb678' },
  { id: 'materials', name: 'Matter, reconsidered', field: 'ADVANCED MATERIALS', year: 2015, description: 'Find the material recipes that survive contact with the real world.', points: 95, cost: 24000, prereqs: ['microelectronics'], rooms: { lab: 2, cleanroom: 1 }, scientists: 6, engineers: 4, income: 2400, reward: 38000, prestige: 22, unlocks: 'Advanced energy research', color: '#b7c698' },
  { id: 'learning', name: 'Patterns in the noise', field: 'MACHINE LEARNING', year: 2018, description: 'Your first locally trained models. A foundation for intelligence outside your own mind.', points: 110, cost: 28000, prereqs: ['microelectronics'], rooms: { lab: 2, server: 1 }, scientists: 7, engineers: 3, income: 2600, reward: 44000, prestige: 25, unlocks: 'Neural architecture research', color: '#bbaace' },
  { id: 'robotics', name: 'The tireless generation', field: 'EMBODIED INTELLIGENCE', year: 2024, description: 'Give local intelligence a body. Build machines that maintain and extend the campus.', points: 135, cost: 32000, prereqs: ['automation'], rooms: { lab: 2, robotics: 1 }, scientists: 7, engineers: 4, income: 3000, reward: 48000, prestige: 28, unlocks: 'Deep science floor · Robotic campus assistants', color: '#ddaa83' },
  { id: 'energy', name: 'An abundant century', field: 'ENERGY SYSTEMS', year: 2026, description: 'Efficient storage, power electronics and thermal recovery make expansion sustainable.', points: 145, cost: 36000, prereqs: ['materials'], rooms: { lab: 2, cleanroom: 1, workshop: 2 }, scientists: 8, engineers: 5, income: 3500, reward: 54000, prestige: 30, unlocks: 'Advanced energy plant', color: '#a7d4b2' },
  { id: 'neural', name: 'A mind of its own', field: 'NEURAL ARCHITECTURE', year: 2026, description: 'Build a reproducible architecture for the intelligence you carried across time.', points: 200, cost: 55000, prereqs: ['learning', 'robotics'], rooms: { lab: 2, server: 2, robotics: 1 }, scientists: 10, engineers: 6, clearance: 2, income: 4200, reward: 68000, prestige: 35, unlocks: 'Frontier floor · Independent intelligence core', color: '#baaad9' },
  { id: 'autonomy', name: 'Beyond the founder', field: 'INDEPENDENT SCIENCE', year: 2036, description: 'An institution that discovers, builds and teaches without your intervention. A future no one remembers.', points: 280, cost: 85000, prereqs: ['neural', 'energy'], rooms: { lab: 2, neural: 1, academy: 1 }, scientists: 12, engineers: 6, clearance: 3, income: 6500, reward: 120000, prestige: 60, unlocks: 'Campaign completion · An open-ended future', color: '#e2c58c' },
];
export const ROLES = {
  scientist: { name: 'Scientist', color: '#aadbc7', salary: 110, description: 'Conducts experiments in research laboratories.' },
  engineer: { name: 'Engineer', color: '#e3bd7e', salary: 100, description: 'Builds prototypes and operates fabrication equipment.' },
  technician: { name: 'Technician', color: '#a4c4d4', salary: 70, description: 'Keeps equipment reliable and construction moving.' },
  scholar: { name: 'Scholar', color: '#c2acd7', salary: 45, description: 'Studies at the academy and becomes a scientist.' },
};
export const FIRST_NAMES = ['Mira','Elias','Yuki','Anika','Jonas','Leila','Theo','Sofia','Arun','Nadia','Felix','Ines','Ada','Samuel','Lin','Noor','Ravi','Eva','Owen','Zara','Clara','Jun','Amir','Maya'];
export const LAST_NAMES = ['Chen','Moreau','Okafor','Voss','Nakamura','Patel','Reyes','Kowalski','Andersen','Haddad','Weber','Park','Santos','Ibrahim','Dubois','Kim','Bennett','Singh','Costa','Novak','Rossi','Mensah','Lind','Watanabe'];
export const TRAITS = [
  { id: 'curious', name: 'Curious', description: 'Learns quickly and enjoys an open research culture.' },
  { id: 'family', name: 'Family-minded', description: 'Values comfortable homes and a good campus life.' },
  { id: 'ambitious', name: 'Ambitious', description: 'Thrives with recognition and a higher living tier.' },
  { id: 'methodical', name: 'Methodical', description: 'Steady experimental work, even under pressure.' },
];
export const EVENTS = [
  { id: 'visitors', title: 'A delegation at the gates', body: 'A university delegation wants to see the campus. A carefully guided tour could bring excellent applicants.', choices: [{ text: 'Open the public wing', note: '+8 prestige · +6 exposure', effect: { prestige: 8, exposure: 6 } }, { text: 'Keep a quiet profile', note: '-4 exposure', effect: { exposure: -4 } }] },
  { id: 'supplier', title: 'An unusual shipment', body: 'A supplier has a surplus of precision instruments. The offer expires today.', choices: [{ text: 'Acquire the instruments', note: '$8,000 · +16 current research', effect: { cash: -8000, research: 16 } }, { text: 'Stay within the budget', note: 'No cost', effect: {} }] },
  { id: 'publication', title: 'The desire to be known', body: 'Your researchers want to present a small part of their work at a conference. Recognition matters, even underground.', choices: [{ text: 'Approve the presentation', note: '+7 morale · +6 prestige · +5 exposure', effect: { morale: 7, prestige: 6, exposure: 5 } }, { text: 'Hold an internal symposium', note: '$3,000 · +5 morale', effect: { cash: -3000, morale: 5 } }] },
  { id: 'families', title: 'A place to call home', body: 'Residents propose a campus festival for families. An institution needs traditions as much as laboratories.', choices: [{ text: 'Fund the festival', note: '$4,000 · +12 morale', effect: { cash: -4000, morale: 12 } }, { text: 'A smaller gathering', note: '+3 morale', effect: { morale: 3 } }] },
  { id: 'attention', title: 'Questions from outside', body: 'Your unusually rapid progress has attracted attention. A public research briefing could establish trust.', choices: [{ text: 'Present reviewed findings', note: '+5 prestige · -8 exposure', effect: { prestige: 5, exposure: -8 } }, { text: 'Commission an internal review', note: '$5,000 · -12 exposure', effect: { cash: -5000, exposure: -12 } }] },
];
export const MILESTONES = [
  { id: 'first', title: 'A foothold in history', description: 'Complete your first research program.', target: 1, metric: 'tech', reward: 16000 },
  { id: 'homes', title: 'More than a workplace', description: 'House 24 residents and build an academy.', target: 24, metric: 'community', reward: 20000 },
  { id: 'silicon', title: 'An industry of your own', description: 'Complete three research programs.', target: 3, metric: 'tech', reward: 25000 },
  { id: 'depth', title: 'A city below the city', description: 'Operate rooms on two underground levels.', target: 2, metric: 'floors', reward: 28000 },
  { id: 'prestige', title: 'The place to be', description: 'Reach 100 institutional prestige.', target: 100, metric: 'prestige', reward: 32000 },
  { id: 'frontier', title: 'Beyond remembered history', description: 'Complete seven research programs.', target: 7, metric: 'tech', reward: 40000 },
  { id: 'independent', title: 'A future of its own', description: 'Complete Beyond the founder.', target: 1, metric: 'victory', reward: 80000 },
];
export const money = n => new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }).format(n);
export const compact = n => Math.abs(n) >= 1000000 ? `${(n / 1000000).toFixed(2)}m` : Math.abs(n) >= 1000 ? `${(n / 1000).toFixed(1)}k` : `${Math.round(n)}`;
export const techById = id => TECHS.find(t => t.id === id);
