import {
  AirVent, AlarmClock, Anchor, Armchair, Baby, Bike, Bird, BookOpen, Brush, Car, Church, CigaretteOff, Clapperboard, Coffee, CookingPot, CupSoda, Dices, Droplets,
  Fan, FerrisWheel, Fish, Flag, Flame, FlameKindling, Footprints, House, LandPlot, Lighthouse, type LucideIcon, Microwave, Mountain, PawPrint, Popcorn, Radio,
  Refrigerator, Sailboat, Sandwich, Ship, ShoppingBag, Snowflake, Sofa, SquareParking, Store, Sun, Tent, Trophy, Tv, Utensils, UtensilsCrossed, Volleyball,
  WashingMachine, Waves, Wifi, Wind, Shirt, ChefHat, Fence, Kayak, Check,
} from "lucide-react";

/**
 * The tick lists on a unit's booking page (D-085), with an icon each. Staff tick from these
 * and can add their own; anything not in the catalog shows with a plain check mark.
 */
export const AMENITIES: Record<string, LucideIcon> = {
  "Alarm Clock": AlarmClock,
  Blender: CupSoda,
  "Board Games": Dices,
  Books: BookOpen,
  "Cable/Satellite TV": Tv,
  "Ceiling Fan": Fan,
  "Coffee Maker": Coffee,
  "Cooking Range": Flame,
  Cookware: CookingPot,
  "Deck Furniture": Armchair,
  Dishes: UtensilsCrossed,
  Dishwasher: Droplets,
  "Hair Dryer": Wind,
  "Ice Maker": Snowflake,
  "Iron and Board": Shirt,
  "Keurig Coffee Maker": Coffee,
  Microwave: Microwave,
  "Mini Refrigerator": Refrigerator,
  Oven: ChefHat,
  "Propane Gas Grill": FlameKindling,
  Radio: Radio,
  "Refrigerator/Freezer": Refrigerator,
  "Sofa Bed": Sofa,
  Television: Tv,
  Toaster: Sandwich,
  Utensils: Utensils,
  Vacuum: Brush,
  "Washer/Dryer": WashingMachine,
  "Wi-Fi": Wifi,
};

export const ACTIVITIES: Record<string, LucideIcon> = {
  "Amusement Park": FerrisWheel,
  "Basketball Court": Trophy,
  "Bike Rentals": Bike,
  "Bird Watching": Bird,
  "Boat Rentals": Sailboat,
  Boating: Ship,
  Churches: Church,
  Cinemas: Clapperboard,
  Fishing: Fish,
  "Golf Course": Flag,
  "Horseback Riding": Footprints,
  "Jet Skiing": Waves,
  Kayaking: Kayak,
  Lighthouses: Lighthouse,
  Marina: Anchor,
  "Miniature Golf": LandPlot,
  "Paddle Boarding": Waves,
  Parasailing: Sun,
  Playground: Baby,
  Restaurants: Utensils,
  "Roller Blading": Footprints,
  Sailing: Sailboat,
  Shopping: ShoppingBag,
  Surfing: Waves,
  Swimming: Waves,
  Tennis: Volleyball,
  "Water Parks": Droplets,
  "Water Skiing": Waves,
  Zoo: PawPrint,
  Hiking: Mountain,
  Camping: Tent,
  Boardwalk: Store,
  Movies: Popcorn,
};

export const FEATURES: Record<string, LucideIcon> = {
  "Air Conditioning": AirVent,
  Deck: Fence,
  "Family Room": Sofa,
  "Full Kitchen": ChefHat,
  "Gas Fireplace": Flame,
  "Non-Smoking": CigaretteOff,
  "Off Street Parking": SquareParking,
  "Outside Hose Bib": Droplets,
  "Pet Friendly": PawPrint,
  "Outdoor Shower": Droplets,
  Garage: Car,
  "Whole House": House,
};

export const CATALOGS = { amenities: AMENITIES, activities: ACTIVITIES, features: FEATURES } as const;
export type CatalogKey = keyof typeof CATALOGS;

export function iconFor(kind: CatalogKey, label: string): LucideIcon {
  return CATALOGS[kind][label] ?? Check;
}
