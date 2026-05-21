export class UpdateCourtDto {
  name?: string;
  location?: string;
  description?: string;
  price_per_hour?: number;
  image_url?: string | null;
  opening_time?: string;
  closing_time?: string;
  status?: string;
}
