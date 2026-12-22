/**
 * Centralized Balancing & Configuration System for MADE — Chicago 1986
 * All economic values, prices, salaries, backgrounds, and simulation parameters live here.
 */

import type {
  BackgroundId,
  BusinessType,
  CommodityId,
  NeighborhoodId,
  SkillKey,
} from './types';

export const GAME_CONFIG = {
  saveVersion: 2,
  startYear: 1986,
  startMonthIndex: 9, // October (0-indexed)
  startDayOfMonth: 14, // Tuesday, Oct 14, 1986
  startHour: 8,
  defaultRealMinutesPerGameDay: 60, // 1 real hour = 1 in-game day (24 in-game mins per real min)
  maxOfflineCatchupDays: 14,
  basePlayerStorageUnits: 12,
  apartmentDailyRentBaseCents: 3500, // $35/day (~$1,050/month or scaled daily)
  dailyLivingExpenseCents: 1800, // $18/day food & transit
  maxLedgerRecords: 400,
  maxSimLogRecords: 120,
  maxNewspaperArchive: 21,
  bankDailyInterestBps: 1, // 0.01% daily
  defaultLoanInterestBpsWeekly: 800, // 8% weekly street credit
  heatDecayPerDay: 3,
  prisonGoodBehaviorPerRoutine: 4,
  prisonWorkshopWageCents: 1400, // $14 commissary wage per shift
} as const;

export const GENERATED_ASSETS = {
  titleBackdrop: '/src/assets/images/title_chicago_1986_1797889398403.jpg',
  portraitBoss: '/src/assets/images/portrait_boss_moretti_1797889398508.jpg',
  portraitBroker: '/src/assets/images/portrait_broker_romano_1797889399138.jpg',
  portraitDetective: '/src/assets/images/portrait_detective_keller_1797889400216.jpg',
  propertyDepot: '/src/assets/images/property_west_loop_depot_1797889399874.jpg',
} as const;

export interface BackgroundConfig {
  id: BackgroundId;
  title: string;
  startingCashCents: number;
  advantages: string;
  disadvantages: string;
  defaultNeighborhood: NeighborhoodId;
  skillBonuses: Partial<Record<SkillKey, number>>;
  startingDebtCents: number;
  startingDebtCreditor?: string;
  initialContactRole?: 'dock_foreman' | 'accountant' | 'mechanic_boss' | 'bartender_regular' | 'romano_associate' | null;
  startingJobPropertyId: string | null;
}

export const BACKGROUNDS: Record<BackgroundId, BackgroundConfig> = {
  dockworker: {
    id: 'dockworker',
    title: 'The Dockworker',
    startingCashCents: 35000, // $350
    advantages: 'Physical endurance and industrial contacts along the river docks.',
    disadvantages: 'Limited savings and demanding shift work.',
    defaultNeighborhood: 'bridgeport',
    skillBonuses: { endurance: 26, observation: 16, discipline: 18, organization: 12 },
    startingDebtCents: 0,
    initialContactRole: 'dock_foreman',
    startingJobPropertyId: 'prop_south_branch_docks',
  },
  bookkeeper: {
    id: 'bookkeeper',
    title: 'The Bookkeeper',
    startingCashCents: 65000, // $650
    advantages: 'Sharp accounting, business management, and clean financial records.',
    disadvantages: 'Limited street connections and modest physical stamina.',
    defaultNeighborhood: 'the_loop',
    skillBonuses: { accounting: 30, businessManagement: 22, organization: 20, legal: 14 },
    startingDebtCents: 0,
    initialContactRole: 'accountant',
    startingJobPropertyId: 'prop_lasalle_accounting',
  },
  mechanic: {
    id: 'mechanic',
    title: 'The Mechanic',
    startingCashCents: 45000, // $450
    advantages: 'Vehicle maintenance skills and a reliable beat-up 1979 Dearborn sedan.',
    disadvantages: 'Existing tool and equipment note owed to the shop supplier.',
    defaultNeighborhood: 'pilsen',
    skillBonuses: { mechanical: 32, endurance: 18, observation: 16, negotiation: 12 },
    startingDebtCents: 28000, // $280 equipment note
    startingDebtCreditor: 'Midwest Tool & Supply',
    initialContactRole: 'mechanic_boss',
    startingJobPropertyId: 'prop_pilsen_garage',
  },
  bartender: {
    id: 'bartender',
    title: 'The Bartender',
    startingCashCents: 30000, // $300
    advantages: 'Broad social intelligence, neighborhood ears, and late-night regulars.',
    disadvantages: 'Thin savings and tiring late-night hours.',
    defaultNeighborhood: 'little_italy',
    skillBonuses: { communication: 28, socialIntelligence: 26, negotiation: 18, observation: 16 },
    startingDebtCents: 0,
    initialContactRole: 'bartender_regular',
    startingJobPropertyId: 'prop_taylor_tavern',
  },
  family_connection: {
    id: 'family_connection',
    title: 'The Family Connection',
    startingCashCents: 20000, // $200
    advantages: 'Warm introduction to a Romano freight associate in West Loop.',
    disadvantages: 'Existing $400 personal debt and quiet neighborhood expectations.',
    defaultNeighborhood: 'west_loop',
    skillBonuses: { socialIntelligence: 20, negotiation: 18, observation: 15, discipline: 14 },
    startingDebtCents: 40000, // $400 owed to Sal Romano's broker
    startingDebtCreditor: 'Sal Bellomo (West Loop)',
    initialContactRole: 'romano_associate',
    startingJobPropertyId: 'prop_west_loop_depot',
  },
  newcomer: {
    id: 'newcomer',
    title: 'The Newcomer',
    startingCashCents: 80000, // $800
    advantages: 'Clean slate, highest starting cash, and no debts or old enemies.',
    disadvantages: 'No established contacts, no job lined up, and unfamiliar streets.',
    defaultNeighborhood: 'wicker_park',
    skillBonuses: { discipline: 18, observation: 18, endurance: 14, communication: 14 },
    startingDebtCents: 0,
    initialContactRole: null,
    startingJobPropertyId: null,
  },
};

export const STRENGTH_TRAITS = [
  'Cool Under Pressure',
  'Sharp Memory for Figures',
  'Word Is Bond',
  'Reads a Room Fast',
] as const;

export const WEAKNESS_TRAITS = [
  'Short Temper',
  'Proud Streak',
  'Slow to Trust',
  'Restless Ambition',
] as const;

export const SKILL_LABELS: Record<SkillKey, { label: string; description: string }> = {
  negotiation: { label: 'Negotiation', description: 'Secures better prices, terms, and counteroffers.' },
  accounting: { label: 'Accounting', description: 'Improves ledger audits, margins, and tax efficiency.' },
  leadership: { label: 'Leadership', description: 'Boosts employee output and crew reliability.' },
  communication: { label: 'Communication', description: 'Builds familiarity faster and smooths tense talks.' },
  businessManagement: { label: 'Business Mgmt', description: 'Raises business revenue and trims operating waste.' },
  organization: { label: 'Organization', description: 'Optimizes logistics, scheduling, and storage.' },
  observation: { label: 'Observation', description: 'Spots police tails, lies, and undervalued goods.' },
  mechanical: { label: 'Mechanical', description: 'Cuts vehicle repair costs and unlocks garage work.' },
  legal: { label: 'Legal Knowledge', description: 'Improves bail, defense strategy, and contract safety.' },
  endurance: { label: 'Endurance', description: 'Reduces fatigue gained from long shifts and labor.' },
  discipline: { label: 'Discipline', description: 'Resists stress and keeps conduct steady in prison.' },
  socialIntelligence: { label: 'Social Intelligence', description: 'Reads NPC attitudes and unlocks introductions.' },
};

export interface CommodityConfig {
  id: CommodityId;
  name: string;
  category: 'wholesale' | 'food' | 'industrial' | 'luxury' | 'contraband';
  unitLabel: string;
  unitStorageSize: number;
  basePriceCents: number;
  elasticity: number;
  smoothingFactor: number;
  initialSupply: number;
  initialDemand: number;
  isRestricted: boolean;
}

export const COMMODITIES: CommodityConfig[] = [
  {
    id: 'produce',
    name: 'Restaurant Produce Crates',
    category: 'food',
    unitLabel: 'crate',
    unitStorageSize: 1,
    basePriceCents: 4500, // $45
    elasticity: 0.7,
    smoothingFactor: 0.25,
    initialSupply: 180,
    initialDemand: 190,
    isRestricted: false,
  },
  {
    id: 'olive_oil',
    name: 'Imported Olive Oil Tins',
    category: 'wholesale',
    unitLabel: 'case',
    unitStorageSize: 1,
    basePriceCents: 8500, // $85
    elasticity: 0.85,
    smoothingFactor: 0.22,
    initialSupply: 120,
    initialDemand: 132,
    isRestricted: false,
  },
  {
    id: 'lumber',
    name: 'Construction Lumber Bundles',
    category: 'industrial',
    unitLabel: 'bundle',
    unitStorageSize: 2,
    basePriceCents: 11000, // $110
    elasticity: 0.75,
    smoothingFactor: 0.2,
    initialSupply: 100,
    initialDemand: 105,
    isRestricted: false,
  },
  {
    id: 'auto_parts',
    name: 'Domestic Auto Parts Lots',
    category: 'industrial',
    unitLabel: 'crate',
    unitStorageSize: 2,
    basePriceCents: 13500, // $135
    elasticity: 0.8,
    smoothingFactor: 0.2,
    initialSupply: 90,
    initialDemand: 94,
    isRestricted: false,
  },
  {
    id: 'spirits',
    name: 'Wholesale Spirits Cases',
    category: 'wholesale',
    unitLabel: 'case',
    unitStorageSize: 1,
    basePriceCents: 12000, // $120
    elasticity: 0.9,
    smoothingFactor: 0.24,
    initialSupply: 115,
    initialDemand: 128,
    isRestricted: false,
  },
  {
    id: 'tailoring_cloth',
    name: 'Italian Wool & Cloth Bolts',
    category: 'luxury',
    unitLabel: 'bolt',
    unitStorageSize: 1,
    basePriceCents: 16500, // $165
    elasticity: 0.95,
    smoothingFactor: 0.18,
    initialSupply: 70,
    initialDemand: 76,
    isRestricted: false,
  },
  {
    id: 'untaxed_cigarettes',
    name: 'Unstamped Tobacco Cartons',
    category: 'contraband',
    unitLabel: 'crate',
    unitStorageSize: 1,
    basePriceCents: 10000, // $100
    elasticity: 1.05,
    smoothingFactor: 0.28,
    initialSupply: 65,
    initialDemand: 85,
    isRestricted: true,
  },
  {
    id: 'watch_lots',
    name: 'Off-Manifest Watch Lots',
    category: 'contraband',
    unitLabel: 'parcel',
    unitStorageSize: 1,
    basePriceCents: 24000, // $240
    elasticity: 1.1,
    smoothingFactor: 0.25,
    initialSupply: 40,
    initialDemand: 52,
    isRestricted: true,
  },
];

export interface BusinessTypeConfig {
  type: BusinessType;
  label: string;
  inputCommodityId: CommodityId;
  inputUnitsPerDay: number;
  baseDailyRevenuePerDemandCents: number; // scaled by neighborhood commercial demand
  dailyPayrollCents: number;
  dailyMaintenanceCents: number;
  storageCapacity: number;
  employeeCount: number;
  description: string;
}

export const BUSINESS_TYPE_CONFIGS: Record<BusinessType, BusinessTypeConfig> = {
  grocery_store: {
    type: 'grocery_store',
    label: 'Neighborhood Grocery Store',
    inputCommodityId: 'produce',
    inputUnitsPerDay: 2,
    baseDailyRevenuePerDemandCents: 38000,
    dailyPayrollCents: 9500,
    dailyMaintenanceCents: 4000,
    storageCapacity: 24,
    employeeCount: 2,
    description: 'Steady neighborhood cash flow fueled by daily fresh produce crates.',
  },
  warehouse: {
    type: 'warehouse',
    label: 'Freight Warehouse',
    inputCommodityId: 'lumber',
    inputUnitsPerDay: 2,
    baseDailyRevenuePerDemandCents: 56000,
    dailyPayrollCents: 14000,
    dailyMaintenanceCents: 6500,
    storageCapacity: 60,
    employeeCount: 3,
    description: 'High-capacity commercial storage and distribution contracts across Chicago.',
  },
  restaurant: {
    type: 'restaurant',
    label: 'Italian Restaurant & Dining Room',
    inputCommodityId: 'olive_oil',
    inputUnitsPerDay: 2,
    baseDailyRevenuePerDemandCents: 52000,
    dailyPayrollCents: 13500,
    dailyMaintenanceCents: 5500,
    storageCapacity: 28,
    employeeCount: 4,
    description: 'High-margin evening dining that builds civic prestige and family ties.',
  },
};

export const PROMOTION_REQUIREMENTS = {
  Associate: { minStreetRep: 15, minDeals: 2, minTrustWithSponsor: 20 },
  Soldier: { minStreetRep: 42, minDeals: 6, minTrustWithSponsor: 50, minWeeksPaidKickUp: 2 },
  Caporegime: { minStreetRep: 68, minDeals: 12, minTrustWithSponsor: 70, minWeeksPaidKickUp: 4 },
} as const;

export interface PossessionCatalogItem {
  id: string;
  name: string;
  category: 'vehicle' | 'clothing' | 'watch' | 'housing_upgrade' | 'document';
  purchaseValueCents: number;
  dailyUpkeepCents: number;
  statusBonus: number;
  storageBonusUnits: number;
  description: string;
}

export const POSSESSIONS_CATALOG: PossessionCatalogItem[] = [
  {
    id: 'pos_tailored_wool_suit',
    name: 'State Street Tailored Wool Suit',
    category: 'clothing',
    purchaseValueCents: 42000, // $420
    dailyUpkeepCents: 200, // $2/day pressing
    statusBonus: 6,
    storageBonusUnits: 0,
    description: 'Sharp charcoal pinstripe suit that lends immediate credibility at sit-downs and Loop offices.',
  },
  {
    id: 'pos_basement_lockbox',
    name: 'Reinforced Steel Storage Lockers',
    category: 'housing_upgrade',
    purchaseValueCents: 65000, // $650
    dailyUpkeepCents: 300, // $3/day
    statusBonus: 2,
    storageBonusUnits: 10,
    description: 'Heavy-gauge basement shelving and deadbolts adding +10 secure cargo storage units.',
  },
  {
    id: 'pos_used_sedan_1980',
    name: '1980 Oldsmobile Cutlass Sedan',
    category: 'vehicle',
    purchaseValueCents: 165000, // $1,650
    dailyUpkeepCents: 900, // $9/day fuel & parking
    statusBonus: 8,
    storageBonusUnits: 8,
    description: 'Clean dark-maroon coupe with a deep trunk (+8 storage units) for fast district runs.',
  },
  {
    id: 'pos_cargo_van_1981',
    name: '1981 Ford Econoline Cargo Van',
    category: 'vehicle',
    purchaseValueCents: 285000, // $2,850
    dailyUpkeepCents: 1400, // $14/day fuel & maintenance
    statusBonus: 4,
    storageBonusUnits: 18,
    description: 'Unmarked panel van built for Fulton Market and Taylor Street wholesale loads (+18 storage units).',
  },
  {
    id: 'pos_gold_chronograph',
    name: '18k Vintage Dress Chronograph',
    category: 'watch',
    purchaseValueCents: 145000, // $1,450
    dailyUpkeepCents: 100, // $1/day insurance
    statusBonus: 12,
    storageBonusUnits: 0,
    description: 'Discreet heirloom timepiece respected by Loop brokers, restaurant owners, and Capos alike.',
  },
];

