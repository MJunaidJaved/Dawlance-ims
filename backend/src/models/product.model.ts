export interface ProductRow {
  readonly id: string;
  readonly category_id: string;
  readonly brand: string;
  readonly model_code: string;
  readonly name: string;
  readonly is_serialized: number;
  readonly cost_price: number;
  readonly cash_price: number;
  readonly min_cash_price: number | null;
  readonly reorder_level: number;
  readonly is_active: number;
  readonly image_filename: string | null;
  readonly product_type: string | null;
  readonly capacity: string | null;
  readonly inverter_type: string | null;
  readonly credit_price: number | null;
  readonly original_price: number | null;
  readonly warranty: string | null;
  readonly card_discount: string | null;
  readonly description: string | null;
  readonly specs: string | null;   // JSON string
  readonly url: string | null;
  readonly catalog_product_id?: string | null;
  readonly thumbnail_url?: string | null;   // joined from catalog_products
  readonly created_at: string;
  readonly updated_at: string;
  readonly deleted_at: string | null;
}

export interface ProductWithStockRow extends ProductRow {
  readonly qty_on_hand: number;
}

export interface CatalogSpecSection {
  readonly section: string;
  readonly items: { readonly label: string; readonly value: string }[];
}

export interface CatalogDetail {
  readonly id: string;
  readonly family: string;
  readonly colour: string | null;
  readonly model_code: string | null;
  readonly list_price: number | null;
  readonly original_price: number | null;
  readonly attrs: Record<string, string | number | boolean>;
  readonly specs: CatalogSpecSection[];
  readonly warranty: Record<string, string> | null;
  readonly thumbnail_url: string | null;
  readonly gallery: string[];
  readonly source_url: string | null;
}
