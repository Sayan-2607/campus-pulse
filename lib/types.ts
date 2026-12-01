export type Tier = { min: number; price: number };

export type Drop = {
  id: string;
  restaurant_id: string;
  restaurant_name?: string;
  title: string;
  item_name: string;
  category: string;
  diet: string;
  base_price: number;
  tiers: Tier[];
  capacity: number;
  pickup_zone_id: string;
  join_deadline: string;
  checkout_deadline: string;
  status: "draft" | "active" | "unlocked" | "expired" | "closed";
  participants: number;
  completed_orders: number;
  synthetic: boolean;
};

export type PodEconomics = {
  orders: number;
  solo_cost_per_order: number;
  pod_cost_per_order: number;
  saving_per_order: number;
  riders_needed: number;
  assumptions: string;
};

export type DropView = {
  drop: Drop;
  current_price: number;
  current_tier: number;
  next_tier: { needed: number; price: number } | null;
  discount_pct: number;
  unlock_needed: number;
  seats_left: number;
  join_seconds_left: number;
  checkout_seconds_left: number;
  ladder: string;
  pod_economics: PodEconomics;
  rules: string[];
  me?: { joined: boolean; ordered: boolean; holdout: boolean };
  funnel?: Funnel;
};

export type Funnel = { reach: number; joined: number; left: number; checkout_started: number; completed: number };

export type Bucket = { key: string; count?: number; suppressed: boolean };

export type Zone = { id: string; name: string; kind: string; x: number; y: number; pickup_point: boolean };

export type Restaurant = {
  id: string;
  name: string;
  categories: string[];
  veg_only: boolean;
  capacity_per_slot: number;
  food_cost_ratio: number;
  avg_price: number;
};

export type Cluster = {
  cluster_id: string;
  size: number;
  size_display?: number;
  category: string;
  diet: string;
  budget_median: number;
  budget_iqr: [number, number];
  window: [string, string];
  window_center: string;
  zones: Record<string, number>;
  top_zone: string;
  cohesion: number;
  explanation: string;
};

export type Learning = {
  drop_id: string;
  title: string;
  restaurant: string;
  outcome: "expired" | "closed";
  funnel: Funnel;
  diagnosis: {
    primary_cause?: string;
    causes?: { cause: string; severity: number; evidence: string; fix: string }[];
    suggested_threshold?: number | null;
    rates?: Record<string, number | null>;
    status?: string;
  };
};
