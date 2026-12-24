/**
 * A product is never allowed to have a zero price (profit and margin become meaningless). Catalog models that have no
 * published price yet, and products created before this rule, get this placeholder instead: Rs 10,000. Such models
 * stay hidden from sale (is_active = 0) until someone enters the real price. Cost defaults to the selling price, which
 * means "no profit assumed" rather than inventing a margin; receiving stock replaces it with the real purchase cost.
 */
export const PLACEHOLDER_PRICE_PAISA = 1_000_000;
