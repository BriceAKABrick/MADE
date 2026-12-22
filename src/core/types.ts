/**
 * MADE — Chicago 1986
 * Core Domain Model & Persistent World State Types
 * All monetary amounts are strictly integer cents (e.g. $12.50 = 1250).
 */

export type Gender = 'Male' | 'Female';

export type BackgroundId =
  | 'dockworker'
  | 'bookkeeper'
  | 'mechanic'
  | 'bartender'
  | 'family_connection'
  | 'newcomer';

export type NeighborhoodId =
  | 'the_loop'
  | 'west_loop'
  | 'little_italy'
  | 'bridgeport'
  | 'chinatown'
  | 'pilsen'
  | 'near_north'
  | 'lincoln_park'
  | 'wicker_park'
  | 'humboldt_park'
  | 'south_shore'
  | 'back_of_yards';

export type FamilyRank =
  | 'Civilian'
  | 'Associate'
  | 'Soldier'
  | 'Caporegime'
  | 'Consigliere'
  | 'Underboss'
  | 'Boss';

export type SkillKey =
  | 'negotiation'
  | 'accounting'
  | 'leadership'
  | 'communication'
  | 'businessManagement'
  | 'organization'
  | 'observation'
  | 'mechanical'
  | 'legal'
  | 'endurance'
  | 'discipline'
  | 'socialIntelligence';

export type CommodityId =
  | 'olive_oil'
  | 'spirits'
  | 'tailoring_cloth'
  | 'produce'
  | 'lumber'
  | 'auto_parts'
  | 'untaxed_cigarettes'
  | 'watch_lots';

export type BusinessType = 'grocery_store' | 'warehouse' | 'restaurant';

export type PropertyCategory =
  | 'apartment'
  | 'warehouse'
  | 'grocery_store'
  | 'restaurant'
  | 'bar'
  | 'auto_shop'
  | 'social_club'
  | 'office'
  | 'docks'
  | 'precinct'
  | 'courthouse'
  | 'prison';

export type ExternalSectorAccountId =
  | 'external_consumer_sector'
  | 'external_wholesale_producers'
  | 'external_landlords'
  | 'external_labor_market'
  | 'external_municipal_court'
  | 'external_bank_interest'
  | 'external_retail_dealers';

export type LegacySystemAccountId =
  | 'system_economy'
  | 'system_employer'
  | 'system_landlord'
  | 'system_tax_and_fees'
  | 'system_organization';

export type FinancialAccountId =
  | 'player_cash'
  | 'player_bank'
  | 'player_business_funds'
  | 'player_receivables'
  | 'player_debts'
  | ExternalSectorAccountId
  | LegacySystemAccountId
  | `npc:${string}`
  | `biz:${string}`
  | `org:${string}`
  | `market:${CommodityId}`;

export type TransactionCategory =
  | 'employment'
  | 'trade_purchase'
  | 'trade_sale'
  | 'rent'
  | 'bills'
  | 'business_revenue'
  | 'business_expense'
  | 'business_rent'
  | 'business_restock'
  | 'business_capital_contribution'
  | 'business_owner_draw'
  | 'market_replenishment'
  | 'npc_income'
  | 'npc_tribute'
  | 'payroll'
  | 'property_purchase'
  | 'bank_transfer'
  | 'debt_repayment'
  | 'credit_issued'
  | 'kick_up'
  | 'legal_fee'
  | 'prison_wage'
  | 'commissary'
  | 'favor_or_gift'
  | 'possession_purchase'
  | 'possession_sale'
  | 'bail_bond'
  | 'contract_payout'
  | 'initial_capital';

export type TransactionStatus = 'completed' | 'rejected';

export interface EconomicFlowStats {
  openingTrackedSupplyCents: number;
  externalInflowsCents: number;
  externalOutflowsCents: number;
  inflowsBySector: Record<string, number>;
  outflowsBySector: Record<string, number>;
  totalTransactionsCount: number;
  rejectedTransactionsCount: number;
  processedTxIds: string[];
}

export interface EconomyReconciliationReport {
  openingTrackedSupplyCents: number;
  currentTrackedSupplyCents: number;
  externalInflowsCents: number;
  externalOutflowsCents: number;
  expectedTrackedSupplyCents: number;
  reconciliationDifferenceCents: number;
  breakdown: {
    playerCashCents: number;
    playerBankCents: number;
    playerBusinessFundsCents: number;
    npcCashCents: number;
    npcBusinessFundsCents: number;
    orgTreasuryCents: number;
    marketBudgetCents: number;
  };
  inflowsBySector: Record<string, number>;
  outflowsBySector: Record<string, number>;
}

export type ObligationLineCategory =
  | 'rent'
  | 'living_expense'
  | 'possession_upkeep'
  | 'due_debt'
  | 'kick_up';

export interface ObligationLineItem {
  category: ObligationLineCategory;
  label: string;
  amountCents: number;
  creditorName?: string;
}

export interface ObligationBreakdown {
  periodLabel: string;
  rentCents: number;
  livingCents: number;
  upkeepCents: number;
  dueDebtsCents: number;
  kickUpCents: number;
  nightlyTotalCents: number;
  totalCents: number;
  items: ObligationLineItem[];
}

export type HousingTierId = 'boarding_room' | 'walkup_apartment' | 'comfortable_flat';

export interface PendingDecision {
  id: string;
  dayCreated: number;
  deadlineDay: number;
  category: 'housing_eviction' | 'debt_default' | 'business_insolvency';
  title: string;
  summary: string;
  relatedEntityId: string;
  resolved: boolean;
}

export interface SkillProgress {
  value: number; // 0..100
  practiceCountToday: number;
}

export type CharacterSkills = Record<SkillKey, SkillProgress>;

export interface InventoryLot {
  commodityId: CommodityId;
  quantity: number;
  unitCostCents: number;
  locationPropertyId: string;
}

export interface Possession {
  id: string;
  name: string;
  category: 'vehicle' | 'clothing' | 'watch' | 'housing_upgrade' | 'document';
  purchaseValueCents: number;
  dailyUpkeepCents: number;
  statusBonus: number;
  storageBonusUnits: number;
  condition: number; // 0..100
  description: string;
}

export type DebtObligationType =
  | 'rent_arrears'
  | 'living_arrears'
  | 'business_rent'
  | 'business_payroll'
  | 'personal_loan'
  | 'trade_credit'
  | 'secured_loan';

export type DebtEnforcementStage =
  | 'current'
  | 'reminder'
  | 'formal_notice'
  | 'payment_demand'
  | 'negotiation_window'
  | 'terminated'
  | 'defaulted';

export interface DebtRecord {
  id: string;
  creditorId: string;
  creditorName: string;
  creditorAccountId?: FinancialAccountId;
  representativeNpcId?: string | null;
  associatedTransactionId?: string | null;
  debtorId: string;
  debtorName: string;
  obligationType?: DebtObligationType;
  contractOrLeaseId?: string;
  principalCents: number;
  accruedChargesCents?: number;
  paymentsReceivedCents?: number;
  remainingCents: number;
  interestBpsWeekly: number; // basis points (e.g. 500 = 5%)
  originalDueDay?: number;
  mostRecentDueDay?: number;
  dueDay: number;
  nextReviewDay?: number;
  reason: string;
  termsSummary?: string;
  collateralAssetId?: string | null;
  missedPayments: number;
  enforcementStage?: DebtEnforcementStage;
  status: 'active' | 'paid' | 'defaulted';
}

export interface PromiseRecord {
  id: string;
  npcId: string;
  description: string;
  dueDay: number;
  status: 'open' | 'kept' | 'broken';
  createdDay: number;
}

export interface ActiveContract {
  id: string;
  promiseId: string;
  issuerNpcId: string;
  issuerName: string;
  organizationId: string | null;
  kind: 'deliver_commodity' | 'collect_marker' | 'audit_books' | 'escort_shipment';
  title: string;
  description: string;
  commodityId?: CommodityId;
  requiredQty?: number;
  rewardCents: number;
  heatImpact: number;
  streetRepReward: number;
  publicRepReward: number;
  trustReward: number;
  acceptedDay: number;
  dueDay: number;
  status: 'active' | 'completed' | 'failed';
}

export interface PlayerEmployment {
  propertyId: string;
  employerNpcId: string;
  title: string;
  shiftWageCents: number;
  shiftHours: number;
  fatigueCost: number;
  primarySkill: SkillKey;
  shiftsCompleted: number;
}

export interface PlayerCharacter {
  id: string;
  firstName: string;
  lastName: string;
  nickname: string;
  gender: Gender;
  age: number;
  birthYear: number;
  portraitId: string;
  backgroundId: BackgroundId;
  strengthTrait: string;
  weaknessTrait: string;
  homeNeighborhoodId: NeighborhoodId;
  residencePropertyId: string;
  housingTier?: HousingTierId;
  evictedCount?: number;
  currentNeighborhoodId: NeighborhoodId;
  organizationId: string | null;
  rank: FamilyRank;
  weeklyKickUpCents: number;
  kickUpPaidThisWeekCents: number;
  weeksPaidKickUp: number;
  missedKickUpWeeks: number;
  health: number; // 0..100
  fatigue: number; // 0..100 (0 = rested, 100 = exhausted)
  stress: number; // 0..100
  streetReputation: number; // 0..100
  publicReputation: number; // 0..100
  heat: number; // 0..100 (law enforcement attention generated by actions)
  baseStorageCapacity: number;
  skills: CharacterSkills;
  employment: PlayerEmployment | null;
  possessions: Possession[];
  dailyRentCents: number;
  rentDueDay: number;
  missedRentDays: number;
  activeAttorneyNpcId: string | null;
  milestones: { day: number; title: string; detail: string }[];
  alive: boolean;
}

export interface FinancialAccounts {
  player_cash: number;
  player_bank: number;
  player_business_funds: number;
  player_receivables: number;
  player_debts: number;
}

export interface LedgerEntry {
  id: string;
  txId?: string;
  timestampMinutes: number; // minutes since Day 1 00:00
  day: number;
  sourceAccount: FinancialAccountId;
  destinationAccount: FinancialAccountId;
  amountCents: number; // strictly positive integer
  category: TransactionCategory;
  associatedEntityId: string | null;
  associatedEntityName: string;
  contractOrEventId?: string | null;
  description: string;
  status?: TransactionStatus;
  playerCashAfterCents: number;
  playerBankAfterCents: number;
}

export interface Neighborhood {
  id: NeighborhoodId;
  name: string;
  districtCode: string;
  zoneType: 'commercial' | 'industrial' | 'residential' | 'mixed';
  polygon: [number, number][]; // SVG 1000x1000 atlas coords
  labelPos: [number, number];
  population: number;
  avgHouseholdWealthCents: number;
  commercialDemand: number; // 0..100
  propertyValueIndex: number; // 50..200
  rentLevelCents: number;
  unemploymentPct: number; // 0..40
  crimeRate: number; // 0..100
  policePresence: number; // 0..100
  controllingOrgId: string | null;
  familyInfluence: Record<string, number>; // orgId -> 0..100
  publicReputation: number;
  recentIncident: string;
}

export interface TradeOffer {
  id: string;
  offerVersion?: number;
  commodityId: CommodityId;
  side: 'sell_to_player' | 'buy_from_player';
  quantityAvailable: number;
  unitPriceCents: number;
  expiresDay: number;
  brokerNpcId: string;
  counterpartyAccountId?: FinancialAccountId;
  stockSource?: 'business_input' | 'property_merchandise';
  isUnderground: boolean;
  heatImpact: number;
  note: string;
}

export interface Property {
  id: string;
  name: string;
  address: string;
  neighborhoodId: NeighborhoodId;
  category: PropertyCategory;
  x: number; // SVG 1000x1000 map coords
  y: number;
  ownerId: string; // 'player' | npcId | orgId | 'city_chicago'
  ownerName: string;
  landlordAccountId?: FinancialAccountId;
  controllingOrgId: string | null;
  valueCents: number;
  dailyRentCents: number;
  forSale: boolean;
  occupancyPct: number;
  storageCapacity: number;
  storageUsed: number;
  merchandiseStock?: Partial<Record<CommodityId, number>>;
  imageKey: string;
  description: string;
  managerNpcId: string | null;
  activeOffer: TradeOffer | null;
  jobOpening: {
    title: string;
    shiftWageCents: number;
    shiftHours: number;
    fatigueCost: number;
    primarySkill: SkillKey;
  } | null;
  businessId: string | null;
}

export interface BusinessRecord {
  id: string;
  propertyId: string;
  name: string;
  businessType: BusinessType;
  ownerId: string;
  landlordAccountId?: FinancialAccountId;
  neighborhoodId: NeighborhoodId;
  managerNpcId: string | null;
  employeeCount: number;
  dailyPayrollCents: number;
  dailyMaintenanceCents: number;
  dailyRentCents: number;
  operatingFundsCents: number;
  inputCommodityId: CommodityId;
  inputUnitsPerDay: number;
  inputStock: number;
  storageCapacity: number;
  quality: number; // 0..100
  reputation: number; // 0..100
  lastDailyRevenueCents: number;
  lastDailyRentPaidCents?: number;
  lastDailyProfitCents: number;
  isOpen: boolean;
  closureStatus?: 'open' | 'insolvent_closed' | 'owner_closed';
  closedDay?: number | null;
  consecutiveInsolventDays?: number;
  shortageDays: number;
  totalLifetimeProfitCents: number;
}

export interface CommodityMarketState {
  id: CommodityId;
  name: string;
  category: 'wholesale' | 'food' | 'industrial' | 'luxury' | 'contraband';
  unitLabel: string;
  unitStorageSize: number;
  basePriceCents: number;
  currentPriceCents: number;
  previousPriceCents: number;
  buyQuoteCents?: number; // BID: what exchange pays a seller
  sellQuoteCents?: number; // ASK: what a buyer pays the exchange
  elasticity: number;
  smoothingFactor: number;
  availableSupply: number;
  normalStockTarget?: number;
  replenishmentRate?: number;
  storageCapacity?: number;
  purchasingBudgetCents?: number;
  targetBudgetCents?: number;
  locationNeighborhoodId?: NeighborhoodId;
  inventoryOwnerId?: string;
  currentDemand: number;
  recentDemand?: number;
  attemptedDemand?: number;
  recentSupply?: number;
  lastPriceUpdateDay?: number;
  daysAtPriceLimit?: number;
  isRestricted: boolean;
  priceHistoryCents: number[];
}

export interface NPCPersonality {
  ambition: number;
  greed: number;
  loyalty: number;
  honesty: number;
  patience: number;
  aggression: number;
  caution: number;
  discipline: number;
  empathy: number;
  intelligence: number;
  confidence: number;
  pride: number;
  sociability: number;
  adaptability: number;
  riskTolerance: number;
  vindictiveness: number;
}

export interface NPCMemory {
  reported?: boolean;
  id: string;
  day: number;
  category:
    | 'deal_success'
    | 'deal_failed'
    | 'unpaid_debt'
    | 'broken_promise'
    | 'favor'
    | 'insult'
    | 'betrayal'
    | 'arrest'
    | 'gossip'
    | 'employment'
    | 'kick_up';
  summary: string;
  emotionalImpact: number; // -50..+50
  importance: number; // 1..100
  confidence: number; // 0..100
  sourceNpcId: string | null;
  financialImpactCents: number;
}

export type NPCDetailTier = 'major' | 'secondary' | 'abstract';

export interface NPCNeeds {
  financialSecurity: number; // 0..100 (100 = secure, 0 = severe crisis)
  rest: number; // 0..100
  health: number; // 0..100
  socialBelonging: number; // 0..100
  stability: number; // 0..100
  advancement: number; // 0..100
  familyObligation: number; // 0..100
  reputation: number; // 0..100
  independence: number; // 0..100
}

export type NPCGoalType =
  | 'financial_security'
  | 'career_advancement'
  | 'business_expansion'
  | 'debt_repayment'
  | 'personal_safety'
  | 'family_loyalty'
  | 'law_enforcement'
  | 'revenge'
  | 'secure_employment'
  | 'build_savings'
  | 'maintain_housing'
  | 'improve_skill'
  | 'purchase_asset'
  | 'develop_business'
  | 'maintain_reputation'
  | 'org_responsibility'
  | 'recover_hardship'
  | 'improve_relationship';

export interface NPCGoal {
  id: string;
  type: NPCGoalType;
  label: string;
  priority: number; // 1..100
  progress: number; // 0..100
  status?: 'active' | 'completed' | 'failed' | 'abandoned';
  targetValue?: number;
  deadlineDay?: number;
  createdDay?: number;
  completedDay?: number | null;
  relatedEntityId?: string | null;
}

export type NPCScheduleActivity =
  | 'sleeping'
  | 'working'
  | 'resting'
  | 'shopping'
  | 'traveling'
  | 'meeting'
  | 'managing_assets'
  | 'pursuing_goal'
  | 'paying_obligations'
  | 'socializing';

export interface NPCScheduleBlock {
  activity: NPCScheduleActivity;
  hours: number;
  locationPropertyId: string | null;
  neighborhoodId: NeighborhoodId;
  label: string;
}

export interface NPCSchedule {
  day: number;
  totalHoursBudget: number;
  hoursAllocated: number;
  currentActivity: NPCScheduleActivity;
  currentLabel: string;
  blocks: NPCScheduleBlock[];
}

export interface NPCEmploymentRecord {
  employerType: 'business' | 'organization' | 'civic' | 'self_employed' | 'unemployed';
  employerId: string | null;
  propertyId: string | null;
  title: string;
  dailyWageCents: number;
  daysEmployed: number;
  missedPaydays: number;
  unemployedDays: number;
}

export interface NPCInventoryLot {
  acquiredDay?: number;
  commodityId: CommodityId;
  quantity: number;
  avgCostCents: number;
}

export interface NPCAdaptivePreferences {
  commerceConfidence: number; // -30..+30
  careerConfidence: number; // -30..+30
  riskAppetiteBias: number; // -25..+25
  creditCaution: number; // -25..+25
  stabilityPriorityBias: number; // -25..+25
  preferredCommodities: Partial<Record<CommodityId, number>>; // -20..+20
  lastUpdatedDay: number;
}

export interface NPCDecisionRecord {
  day: number;
  goalId: string | null;
  action: string;
  contextSummary: string;
  expectedBenefit: number;
  outcome: 'success' | 'partial' | 'failed' | 'deferred';
  cashDeltaCents: number;
  prefDeltaSummary: string;
}

export interface NPCSimulationMetrics {
  totalWagesPaidCents: number;
  totalLivingPaidCents: number;
  totalRentPaidCents: number;
  totalDebtPaidCents: number;
  totalAutonomousTrades: number;
  totalAutonomousTradeVolumeCents: number;
  totalEmploymentChanges: number;
  totalGoalsCompleted: number;
  totalGoalsFailed: number;
  totalGoalsAbandoned: number;
  totalHardshipEpisodes: number;
  actionCounts: Record<string, number>;
}

export interface AbstractDistrictPopulation {
  residents: number;
  employedPct: number;
  averageSavingsCents: number;
  hardshipPct: number;
  lastUpdatedDay: number;
}

export interface DirectionalRelationship {
  familiarity: number; // 0..100
  trust: number; // -100..100
  respect: number; // -100..100
  friendship: number; // -100..100
  fear: number; // 0..100
  loyalty: number; // -100..100
  resentment: number; // 0..100
  suspicion: number; // 0..100
  financialDependence: number; // 0..100
  personalObligation: number; // -100..100 (positive = NPC owes player, negative = player owes NPC)
  lastInteractionDay: number;
  lastChangeReason: string;
}

export interface NPC {
  circle?: import("./social").Contact[];
  id: string;
  firstName: string;
  lastName: string;
  nickname: string | null;
  gender: Gender;
  age: number;
  occupation: string;
  roleCategory:
    | 'family_member'
    | 'business_owner'
    | 'broker'
    | 'worker'
    | 'lawyer'
    | 'police'
    | 'detective'
    | 'federal_agent'
    | 'judge'
    | 'inmate'
    | 'guard';
  organizationId: string | null;
  rank: FamilyRank;
  neighborhoodId: NeighborhoodId;
  workPropertyId: string | null;
  portraitKey: string;
  cashCents: number;
  debtsCents: number;
  personality: NPCPersonality;
  goals: NPCGoal[];
  memories: NPCMemory[];
  relationshipToPlayer: DirectionalRelationship;
  knownByPlayer: boolean;
  knownOrgRole: boolean;
  learnedDealsCount: number;
  failedDealsCount: number;
  partnerReliabilityEstimate: number; // 0..100
  status: 'active' | 'imprisoned' | 'deceased';
  bioNote: string;
  // Alpha 0.2.0 Autonomous NPC Intelligence fields (optional for backwards save compatibility)
  detailTier?: NPCDetailTier;
  needs?: NPCNeeds;
  schedule?: NPCSchedule;
  employment?: NPCEmploymentRecord;
  dailyLivingCostCents?: number;
  dailyRentCents?: number;
  housingStatus?: 'housed' | 'struggling' | 'precarious';
  storageCapacity?: number;
  inventory?: NPCInventoryLot[];
  assetValueCents?: number;
  skillLevel?: number;
  adaptivePrefs?: NPCAdaptivePreferences;
  recentActions?: string[];
  decisionHistory?: NPCDecisionRecord[];
  goalsCompletedCount?: number;
  goalsFailedCount?: number;
  lastDecisionDay?: number;
}

export interface Organization {
  id: string;
  name: string;
  shortName: string;
  colorHex: string;
  primaryNeighborhoodId: NeighborhoodId;
  specialty: string;
  culture: string;
  treasuryCents: number;
  bossNpcId: string;
  underbossNpcId: string;
  consigliereNpcId: string;
  reputation: number;
  politicalInfluence: number;
  internalStability: number;
  lawEnforcementAttention: number;
  weeklyKickUpAssociateCents: number;
  weeklyKickUpSoldierCents: number;
  relations: Record<string, number>; // otherOrgId -> -100..100
  strategicGoal: string;
}

export interface PoliceCase {
  id: string;
  caseNumber: string;
  incidentTitle: string;
  incidentDay: number;
  locationPropertyId: string;
  locationName: string;
  assignedDetectiveId: string;
  assignedDetectiveName: string;
  suspectId: string;
  evidenceStrength: number; // 0..100
  witnessCount: number;
  investigationProgress: number; // 0..100
  status:
    | 'open_investigation'
    | 'warrant_issued'
    | 'arrested_awaiting_trial'
    | 'dismissed'
    | 'acquitted'
    | 'convicted';
  bailCents: number;
  bailPaid: boolean;
  trialDay: number | null;
  sentenceDays: number;
  evidenceNotes: string[];
}

export interface PrisonState {
  isImprisoned: boolean;
  caseId: string | null;
  facilityName: string;
  entryDay: number;
  sentenceDays: number;
  daysServed: number;
  goodBehaviorScore: number; // 0..100
  commissaryCents: number;
  inmateRespect: number; // 0..100
  guardStanding: number; // 0..100
  routinesCompletedToday: number;
  requiredRoutinesPerDay: number;
  paroleEligibleDay: number;
  paroleHearingPending: boolean;
  lastActivityNote: string;
  activeArea:
    | 'cell_block'
    | 'cafeteria'
    | 'yard'
    | 'library'
    | 'workshop'
    | 'commissary'
    | 'visitation';
}

export interface NewspaperArticle {
  id: string;
  headline: string;
  subhead: string;
  body: string;
  category: 'business' | 'crime' | 'city' | 'property' | 'courts';
  neighborhoodName: string;
}

export interface NewspaperEdition {
  editionNumber: number;
  day: number;
  dateLabel: string;
  leadArticle: NewspaperArticle;
  secondaryArticles: NewspaperArticle[];
}

export interface NotificationItem {
  id: string;
  day: number;
  timeLabel: string;
  sender: string;
  subject: string;
  body: string;
  category: 'financial' | 'organization' | 'legal' | 'personal' | 'business' | 'world';
  read: boolean;
  urgent: boolean;
}

export interface SimulationLogEntry {
  id: string;
  day: number;
  timeLabel: string;
  actor: string;
  action: string;
  rationale: string;
}

export interface NegotiationSession {
  id: string;
  npcId: string;
  kind:
    | 'trade_buy'
    | 'trade_sell'
    | 'credit_request'
    | 'work_raise'
    | 'family_intro'
    | 'favor_ask'
    | 'debt_extension';
  propertyId: string | null;
  commodityId: CommodityId | null;
  offerId?: string | null;
  offerVersion?: number | null;
  counterpartyAccountId?: FinancialAccountId | null;
  tradeDirection?: 'buy_from_counterparty' | 'sell_to_counterparty' | null;
  expiresDay?: number | null;
  settlementTxId?: string;
  settled?: boolean;
  handlingMinutes?: number;
  quantity: number;
  initialAskCents: number;
  currentOfferCents: number;
  round: number;
  maxRounds: number;
  npcDialogue: string;
  npcMoodLabel: string;
  status: 'active' | 'accepted' | 'rejected' | 'walked_away';
  termsSummary: string;
  isUnderground: boolean;
  heatImpact: number;
}

export interface OfflineReturnSummary {
  elapsedDays: number;
  elapsedHours: number;
  businessProfitCents: number;
  payrollCents: number;
  rentCents: number;
  newMessagesCount: number;
  familyDevelopments: number;
  pendingDecisions: number;
  highlights: string[];
}

export interface ScheduledMarker {
  lastDailyTickDay: number;
  lastWeeklyTickWeek: number;
  lastNewspaperDay: number;
}

export interface WorldSettings {
  realMinutesPerGameDay: number; // default 60 (1 real hour = 1 game day)
  sfxVolume: number; // 0..1
  ambienceVolume: number; // 0..1
  muted: boolean;
  showTutorialHints: boolean;
}

export type TutorialAction = 'work_shift' | 'buy_goods' | 'talk_contact' | 'take_assignment';

export interface WorldState {
  saveVersion: number;
  worldSeed: number;
  createdAtEpochMs: number;
  lastSavedEpochMs: number;
  lastRealTickEpochMs: number;
  totalMinutesElapsed: number; // 0 = Oct 14, 1986 08:00 AM
  day: number; // 1-indexed
  hour: number; // 0..23
  minute: number; // 0..59
  player: PlayerCharacter;
  accounts: FinancialAccounts;
  ledger: LedgerEntry[];
  inventory: InventoryLot[];
  debts: DebtRecord[];
  promises: PromiseRecord[];
  contracts: ActiveContract[];
  neighborhoods: Record<NeighborhoodId, Neighborhood>;
  properties: Record<string, Property>;
  businesses: Record<string, BusinessRecord>;
  market: Record<CommodityId, CommodityMarketState>;
  organizations: Record<string, Organization>;
  npcs: Record<string, NPC>;
  policeCases: PoliceCase[];
  prison: PrisonState;
  newspapers: NewspaperEdition[];
  notifications: NotificationItem[];
  simulationLog: SimulationLogEntry[];
  archivedCharacters: {
    name: string;
    backgroundId: BackgroundId;
    daysLived: number;
    finalRank: FamilyRank;
    finalNetWorthCents: number;
    causeOfEnd: string;
  }[];
  scheduled: ScheduledMarker;
  settings: WorldSettings;
  rngState: number;
  economicFlowStats?: EconomicFlowStats;
  npcSimulationMetrics?: NPCSimulationMetrics;
  abstractDistrictPopulations?: Partial<Record<NeighborhoodId, AbstractDistrictPopulation>>;
  pendingDecisions?: PendingDecision[];
  pendingReturnSummary: OfflineReturnSummary | null;
  tutorialStep: number; // 0..4, 4 = complete
  tutorialDone?: TutorialAction[]; // absent only in saves from before Alpha 0.2.5
}

export interface PurchaseForecast {
  cashOnHandCents: number;
  bankBalanceCents?: number;
  combinedLiquidCents?: number;
  upcomingObligationsCents: number;
  obligationLabel: string;
  obligationBreakdown: ObligationBreakdown;
  purchaseCostCents: number;
  projectedBalanceCents: number;
  projectedCombinedLiquidCents?: number;
  availableStorageUnits: number;
  requiredStorageUnits: number;
  canAffordCash: boolean;
  hasStorageRoom: boolean;
  warnings: string[];
}

export interface TradePreview {
  side: 'buy' | 'sell';
  commodityId: CommodityId;
  quantity: number;
  unitPriceCents: number;
  totalAmountCents: number;
  estimatedCostBasisCents: number;
  estimatedNetProfitCents: number;
  handlingMinutes: number;
  counterpartyAvailableUnits: number;
  counterpartyBudgetCents: number | null;
  canExecute: boolean;
  blockingReason: string | null;
  warnings: string[];
}
