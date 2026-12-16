export const VERSION = 2;
export const DAY_SECONDS = 1.2;
export const GRID = 24;
export const PLOT = 4;
export const MAX_DECKS = 12;
export const MAX_CAMPUSES = 8;
export const EPOCH = Date.UTC(1990, 0, 1);

export const SECTORS = {
  software: { name: 'Software', title: 'Write what 1990 needs', pitch: 'Automate a business. Ship a product years ahead of its market.', gig: 'Business automation contract', reward: 6500, days: 3, cost: 18000, income: 1500, development: 12, color: '#a9d2bb', icon: 'terminal', boom: 1994, skills: 'engineering' },
  games: { name: 'Games', title: 'Start a game studio', pitch: 'Make the games nobody has imagined yet. Build your own audience.', gig: 'Commissioned game prototype', reward: 9000, days: 4, cost: 24000, income: 1750, development: 18, color: '#dcaa83', icon: 'robot', boom: 1993, skills: 'creative' },
  music: { name: 'Music', title: 'Make a different sound', pitch: 'Produce records, score films, and build a catalog that earns royalties.', gig: 'Production and scoring commission', reward: 4500, days: 2, cost: 12000, income: 1100, development: 9, color: '#c5b2d7', icon: 'server', boom: 1991, skills: 'creative' },
  engineering: { name: 'Engineering', title: 'Redesign the machinery', pitch: 'Sell better designs, then become the manufacturer everyone depends on.', gig: 'Industrial design commission', reward: 8000, days: 4, cost: 30000, income: 2200, development: 15, color: '#d4bd85', icon: 'bench', boom: 1997, skills: 'engineering' },
  education: { name: 'Education', title: 'Teach a generation', pitch: 'Build learning tools and institutions around a better way to learn.', gig: 'Technical course commission', reward: 5500, days: 3, cost: 20000, income: 1400, development: 14, color: '#b5c68a', icon: 'bookcase', boom: 1996, skills: 'science' },
  computing: { name: 'Computing', title: 'Build the infrastructure', pitch: 'Begin with optimization work. Grow into networks, cloud, and intelligence.', gig: 'Systems optimization contract', reward: 7500, days: 4, cost: 40000, income: 2600, development: 20, color: '#98bfcc', icon: 'cooler', boom: 2005, skills: 'engineering' },
};

export const STUDIO_ROOMS = {
  development: { name: 'Development room', icon: 'desk', w: 3, h: 2, cost: 6000, upkeep: 25, capacity: 6, sector: 'software', color: '#80b5a0', description: 'Six workstations for software and systems. Improves product delivery.' },
  recording: { name: 'Recording studio', icon: 'server', w: 3, h: 2, cost: 5000, upkeep: 20, capacity: 6, sector: 'music', color: '#b39ac5', description: 'A production room for scoring, recording, and your first catalog.' },
  creative: { name: 'Game studio', icon: 'robot', w: 3, h: 2, cost: 6500, upkeep: 25, capacity: 6, sector: 'games', color: '#cfad7d', description: 'A small team can turn future game design into an early hit.' },
  workshop: { name: 'Prototype workshop', icon: 'bench', w: 3, h: 2, cost: 9000, upkeep: 35, capacity: 6, sector: 'engineering', color: '#ccad77', description: 'Six engineering workstations and physical prototyping capability.' },
  laboratory: { name: 'First laboratory', icon: 'microscope', w: 3, h: 2, cost: 12500, upkeep: 40, capacity: 6, research: 8, color: '#a6cbbb', description: 'Conduct physical experiments and begin recruiting your research team.' },
  seminar: { name: 'Seminar room', icon: 'bookcase', w: 3, h: 2, cost: 7500, upkeep: 20, capacity: 6, sector: 'education', color: '#b7c289', description: 'Test your education model with a small cohort.' },
};

export const DISTRICTS = {
  headquarters: { name: 'Civic core', group: 'Civic', cost: 0, days: 0, upkeep: 500, housing: 240, power: 350, food: 300, water: 300, health: 300, transit: 600, amenities: 300, education: 100, color: '#9bbdae', description: 'The campus administration and vertical interchange. A starting foundation for a city.' },
  habitat: { name: 'Residential district', group: 'Living', cost: 280000, days: 45, upkeep: 1500, housing: 1800, draw: 65, jobs: 80, color: '#dbb28a', description: 'Homes for 1,800 people, with schools, local streets, and shared spaces.' },
  research: { name: 'Research institute', group: 'Research', cost: 420000, days: 60, upkeep: 2800, research: 700, draw: 100, jobs: 900, color: '#a9d3bf', description: 'Laboratories for 700 researchers. Real experiments need skilled people and industrial support.' },
  university: { name: 'University district', group: 'Research', cost: 350000, days: 50, upkeep: 1700, education: 2200, draw: 50, jobs: 500, color: '#becb93', description: 'Educate 2,200 learners under the curriculum and institutional model you choose.' },
  compute: { name: 'Compute district', group: 'Research', cost: 550000, days: 60, upkeep: 3200, compute: 3500, draw: 320, jobs: 150, color: '#9bbdcc', description: 'A data center district. Reproduce intelligence outside the founder and operate the network.', unlock: 'networks' },
  industry: { name: 'Advanced manufacturing', group: 'Industry', cost: 500000, days: 60, upkeep: 2400, industry: 1300, draw: 130, jobs: 900, color: '#d0b182', description: 'Supply precision equipment, materials, machines, and industrial products.' },
  energy: { name: 'Energy district', group: 'Infrastructure', cost: 240000, days: 35, upkeep: 1100, power: 2000, jobs: 100, color: '#d9c081', description: 'Firm generation for an entire arcology. Advanced energy research improves output.' },
  food: { name: 'Food & agriculture', group: 'Infrastructure', cost: 260000, days: 40, upkeep: 1400, food: 5000, draw: 85, jobs: 220, color: '#9ab981', description: 'Controlled-environment farms and food processing for 5,000 residents.' },
  water: { name: 'Water & recycling', group: 'Infrastructure', cost: 220000, days: 35, upkeep: 1000, water: 6000, draw: 45, jobs: 120, color: '#87b7c1', description: 'Water treatment, closed-loop reuse, sanitation, and waste recovery for 6,000 people.' },
  healthcare: { name: 'Health & care district', group: 'Living', cost: 320000, days: 45, upkeep: 1800, health: 6000, draw: 45, jobs: 600, color: '#c4d7c6', description: 'Hospitals, preventative care, and childcare serving 6,000 people.' },
  commons: { name: 'Culture & commons', group: 'Living', cost: 200000, days: 30, upkeep: 900, amenities: 4500, draw: 30, jobs: 350, color: '#a9bf8d', description: 'Parks, shops, recreation, music venues, and places for a city to develop its own culture.' },
  transit: { name: 'Transit interchange', group: 'Infrastructure', cost: 250000, days: 40, upkeep: 1100, transit: 8000, draw: 65, jobs: 140, color: '#bdbaa2', description: 'High-capacity lifts, local transit, and freight connections across every deck.' },
  security: { name: 'Security & administration', group: 'Civic', cost: 280000, days: 35, upkeep: 1300, security: 8000, draw: 30, jobs: 260, color: '#93aab3', description: 'Manage access, classified work, public relations, and city administration.' },
  culture: { name: 'Creative industries', group: 'Industry', cost: 330000, days: 40, upkeep: 1700, creative: 1200, draw: 55, jobs: 1400, color: '#c5a1b3', description: 'Large music, games, film, and software studios. Creative work is a legitimate path to scale.' },
};

export const SITES = [
  { id: 'ridge', name: 'North Ridge', region: 'NORTH AMERICA', x: .22, y: .34, climate: 'Temperate highlands', bonus: 'Balanced operating costs', cost: 250000, upkeep: 1, research: 1, migration: 1 },
  { id: 'harbor', name: 'Pacific Harbor', region: 'EAST ASIA', x: .82, y: .42, climate: 'Coastal metropolis', bonus: '+20% industrial productivity', cost: 600000, upkeep: 1.08, research: 1, migration: 1.12, industry: 1.2 },
  { id: 'alpine', name: 'Alpine Basin', region: 'EUROPE', x: .5, y: .28, climate: 'Alpine valley', bonus: '+20% research quality', cost: 750000, upkeep: 1.18, research: 1.2, migration: 1.05 },
  { id: 'sunbelt', name: 'Helios Mesa', region: 'NORTH AMERICA', x: .18, y: .46, climate: 'Arid plateau', bonus: '+25% energy generation', cost: 500000, upkeep: .95, research: 1, migration: .9, power: 1.25 },
  { id: 'delta', name: 'Delta Gardens', region: 'SOUTH ASIA', x: .7, y: .52, climate: 'River delta', bonus: '+30% population attraction', cost: 550000, upkeep: .85, research: 1, migration: 1.3 },
  { id: 'southern', name: 'Southern Reach', region: 'OCEANIA', x: .87, y: .77, climate: 'Southern coast', bonus: '+20% food production', cost: 650000, upkeep: 1, research: 1, migration: 1.05, food: 1.2 },
  { id: 'atlantic', name: 'Atlantic Institute', region: 'SOUTH AMERICA', x: .32, y: .69, climate: 'Atlantic highlands', bonus: '-20% operating costs', cost: 450000, upkeep: .8, research: 1, migration: 1.1 },
  { id: 'equator', name: 'Equatorial Arc', region: 'AFRICA', x: .54, y: .58, climate: 'Equatorial uplands', bonus: '+25% education capacity', cost: 420000, upkeep: .85, research: 1, migration: 1.15, education: 1.25 },
];

export const EDUCATION = {
  apprenticeship: { name: 'Mastery through practice', description: 'Small teams learn by building. Strong engineering and fast initial training.', quality: 1.05, graduates: 1.25, research: .95, industry: 1.2, cost: .85, unlock: null },
  interdisciplinary: { name: 'Interdisciplinary institutes', description: 'Open curricula connect fields. Slower credentials, broader scientific breakthroughs.', quality: 1.3, graduates: .85, research: 1.3, industry: 1, cost: 1.1, unlock: null },
  mastery: { name: 'Competency-based learning', description: 'Advance on demonstrated understanding. Individual pace and continuous assessment.', quality: 1.2, graduates: 1.15, research: 1.1, industry: 1.05, cost: 1, unlock: 'digital' },
  ai: { name: 'AI-guided education', description: 'A personal tutor for every learner, with human research mentorship.', quality: 1.65, graduates: 1.6, research: 1.3, industry: 1.15, cost: 1.2, unlock: 'learning' },
};
export const CHARTERS = {
  corporation: { name: 'Research corporation', description: 'Commercial discipline funds rapid expansion. Higher external earnings, less residential appeal.', revenue: 1.2, wellbeing: -4, influence: 1 },
  commons: { name: 'Knowledge commons', description: 'Shared prosperity and open education. More attractive to residents and students.', revenue: .92, wellbeing: 8, influence: 1.2 },
  sovereign: { name: 'Independent institute', description: 'Keep critical capabilities inside the campus. Higher research output and stronger security.', revenue: 1, wellbeing: 1, influence: 1.05, research: 1.12 },
};
export const CULTURES = {
  exploratory: { name: 'Exploratory', description: 'Encourage cross-field inquiry and long-term breakthroughs.', research: 1.2, industry: .9, wellbeing: 4 },
  focused: { name: 'Focused programs', description: 'A balanced research portfolio with accountable program leaders.', research: 1, industry: 1, wellbeing: 0 },
  industrial: { name: 'Industrial missions', description: 'Prioritize reproducible products, manufacturing, and commercialization.', research: .9, industry: 1.25, wellbeing: -3 },
};
export const BLUEPRINTS = {
  balanced: { name: 'Balanced city', description: 'Homes, education, research, and industry with complete services.', sequence: ['habitat','food','water','healthcare','commons','transit','energy','university','research','industry','compute','habitat'] },
  university: { name: 'University city', description: 'A large learning ecosystem with homes, mentors, and research.', sequence: ['habitat','university','food','water','healthcare','energy','commons','transit','research','habitat','university','compute'] },
  industrial: { name: 'Industrial arcology', description: 'Manufacturing and computing supported by a skilled resident population.', sequence: ['habitat','industry','energy','food','water','transit','healthcare','commons','research','compute','habitat','industry'] },
  creative: { name: 'Creative metropolis', description: 'An export economy built around games, music, design, and education.', sequence: ['habitat','culture','commons','food','water','healthcare','energy','transit','university','culture','habitat','research'] },
};

export const TECHNOLOGIES = [
  { id:'digital', name:'Digital leverage', field:'APPLIED COMPUTING', description:'Turn the intelligence in your pocket into tools other people can use.', cost:12000, evidence:24, minDays:14, prereqs:[], requires:{}, effect:'Better products · Competency-based education', lead:2 },
  { id:'networks', name:'The connected world', field:'NETWORK INFRASTRUCTURE', description:'Build the software and protocols that make a network economy viable ahead of schedule.', cost:70000, evidence:90, minDays:30, prereqs:['digital'], requires:{research:5}, effect:'Compute districts · Earlier digital markets', lead:3 },
  { id:'fabrication', name:'Tools that build tools', field:'PRECISION MANUFACTURING', description:'Create the instruments and processes that future hardware depends on.', cost:300000, evidence:4000, minDays:90, prereqs:['digital'], requires:{research:35,industry:80}, effect:'+20% manufacturing productivity', lead:3 },
  { id:'learning', name:'A tutor for every mind', field:'EDUCATION SYSTEMS', description:'Develop adaptive teaching that turns mass education into individual mastery.', cost:700000, evidence:6000, minDays:120, prereqs:['networks'], requires:{research:80,education:400}, effect:'AI-guided education · Stronger graduate pipeline', lead:4 },
  { id:'robotics', name:'A tireless workforce', field:'AUTOMATION', description:'Deploy reliable robots throughout factories, farms, logistics, and construction.', cost:1800000, evidence:18000, minDays:180, prereqs:['fabrication','networks'], requires:{research:250,industry:300,compute:300}, effect:'Faster construction · Lower service costs', lead:4 },
  { id:'materials', name:'Matter, reconsidered', field:'MATERIALS SCIENCE', description:'Develop the materials needed for denser cities and more capable machines.', cost:2400000, evidence:24000, minDays:180, prereqs:['fabrication'], requires:{research:400,industry:500}, effect:'More efficient districts · Cheaper vertical expansion', lead:3 },
  { id:'compute', name:'Intelligence infrastructure', field:'LARGE-SCALE COMPUTING', description:'Reproduce your advantage across a physical computing infrastructure.', cost:8000000, evidence:80000, minDays:270, prereqs:['networks','materials'], requires:{research:700,compute:3500,power:1200}, effect:'Larger data centers · Independent AI research', lead:5 },
  { id:'energy', name:'An abundant century', field:'ENERGY & STORAGE', description:'Make dense, self-contained cities possible with abundant clean power.', cost:12000000, evidence:100000, minDays:270, prereqs:['materials','robotics'], requires:{research:850,industry:1200}, effect:'+80% energy generation · Better self-sufficiency', lead:4 },
  { id:'medicine', name:'A longer healthy life', field:'BIOMEDICAL RESEARCH', description:'Translate accelerated discovery into preventative care and healthier communities.', cost:10000000, evidence:90000, minDays:270, prereqs:['learning','materials'], requires:{research:900,health:6000}, effect:'+25% healthcare capacity · Better wellbeing', lead:3 },
  { id:'agi', name:'A mind outside your own', field:'GENERAL INTELLIGENCE', description:'Create independent artificial intelligence that can operate without its founder.', cost:40000000, evidence:260000, minDays:365, prereqs:['compute','learning','robotics'], requires:{research:1500,compute:8000,education:2000}, effect:'Stronger delegated administration · Research acceleration', lead:6 },
  { id:'superintelligence', name:'Beyond remembered history', field:'SUPERINTELLIGENCE', description:'Build a scientific intelligence that exceeds everything you brought from 2026.', cost:180000000, evidence:850000, minDays:540, prereqs:['agi','energy'], requires:{research:3500,compute:16000,education:5000,industry:2400}, effect:'Superintelligence · A genuinely unknown future', lead:10 },
  { id:'autonomy', name:'A civilization of its own', field:'AUTONOMOUS SCIENCE', description:'Integrate education, industry, intelligence, and city administration into a self-sustaining institution.', cost:450000000, evidence:1500000, minDays:540, prereqs:['superintelligence','medicine'], requires:{research:5000,compute:22000,education:8000,industry:5000}, effect:'Institutional independence · Endless expansion', lead:12 },
];
export const OBJECTIVES = {
  intelligence:{name:'Create superintelligence',description:'Complete Beyond remembered history.',test:'intelligence'},
  civilization:{name:'Build an independent civilization',description:'Two self-sufficient arcologies above 10,000 residents and independent superintelligence.',test:'civilization'},
  education:{name:'Transform global education',description:'Educate 50,000 learners at once and reach 80 global influence.',test:'education'},
  industry:{name:'Shape the world economy',description:'Earn $100 million per month across three major enterprises and reach 80 influence.',test:'industry'},
};
export const MILESTONES = [
  {id:'first',name:'Your first foothold',description:'Earn your first money in 1990.',metric:'earned',target:1},
  {id:'product',name:'Something that scales',description:'Launch an independent product or catalog.',metric:'ventures',target:1},
  {id:'institute',name:'A place of your own',description:'Establish your first research campus.',metric:'campuses',target:1},
  {id:'city',name:'A city, not a laboratory',description:'House 10,000 residents in one arcology.',metric:'largestCity',target:10000},
  {id:'network',name:'An institutional network',description:'Operate two arcologies with 10,000 residents each.',metric:'largeCities',target:2},
  {id:'education',name:'The place to learn',description:'Educate 10,000 learners at once.',metric:'learners',target:10000},
  {id:'future',name:'A future nobody remembers',description:'Create independent superintelligence.',metric:'intelligence',target:1},
];
export const ERAS = [
  {year:1990,name:'The desktop decade',description:'Personal computing, independent media, and better industrial software.'},
  {year:1995,name:'The network economy',description:'Demand for connected services and digital distribution accelerates.'},
  {year:2000,name:'A market reckoning',description:'Speculative valuations are vulnerable. Real revenue matters.'},
  {year:2005,name:'Computing as infrastructure',description:'Data centers and software platforms become strategic assets.'},
  {year:2010,name:'An always-connected world',description:'Digital products reach global audiences and personal devices.'},
  {year:2020,name:'The intelligence economy',description:'Learning systems reshape creative work, research, and education.'},
  {year:2026,name:'Beyond the remembered world',description:'Your original foreknowledge has run out. Your institutions determine what comes next.'},
];
export const CREW_ROLES = {
  science:{name:'Researcher',salary:90,color:'#b5d7c1',description:'Adds scientific capacity to your early laboratory.'},
  engineering:{name:'Engineer',salary:80,color:'#dcbc85',description:'Speeds product development and increases contract income.'},
  creative:{name:'Creator',salary:70,color:'#c7acd0',description:'Strengthens music, games, and design work.'},
  administration:{name:'Administrator',salary:65,color:'#a4c7cf',description:'Enables automatic contracting and business operations.'},
};
export const PEOPLE = ['Mira Chen','Elias Moreau','Yuki Nakamura','Anika Patel','Jonas Voss','Leila Haddad','Theo Okafor','Sofia Reyes','Arun Singh','Nadia Weber','Felix Park','Ines Costa','Ada Mensah','Samuel Kim','Lin Watanabe','Noor Ibrahim'];
export const technology = id => TECHNOLOGIES.find(t=>t.id===id);
export const yearOf = s => new Date(EPOCH+Math.floor(s.day)*86400000).getUTCFullYear();
export const dateOf = s => new Date(EPOCH+Math.floor(s.day)*86400000);
export const money = value => {
  const abs=Math.abs(value),sign=value<0?'-':'';
  return abs>=1e9?`${sign}$${(abs/1e9).toFixed(2)}B`:abs>=1e6?`${sign}$${(abs/1e6).toFixed(2)}M`:abs>=1e4?`${sign}$${(abs/1e3).toFixed(1)}k`:`${sign}$${Math.round(abs).toLocaleString('en-US')}`;
};
export const number = value => Math.round(value).toLocaleString('en-US');
