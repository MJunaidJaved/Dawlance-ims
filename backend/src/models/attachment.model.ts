export interface AttachmentRow {
  id: string;
  owner_type: 'customer' | 'guarantor' | 'sale' | 'payment' | 'repossession' | 'purchase';
  owner_id: string;
  doc_type: string;
  file_name: string;
  local_path: string | null;
  cloud_url: string | null;
  sha256: string | null;
  created_by: string;
  device_id: string;
  created_at: string;
  server_received_at: string | null;
}
