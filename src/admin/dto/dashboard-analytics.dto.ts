export interface DashboardSummaryResponse {
  totalProducts: number;
  totalOrders: number;
  totalCustomers: number;
  totalRevenue: number;
}

export interface RecentOrderResponse {
  id: number;
  orderNumber: string;
  customerName: string;
  customerEmail: string;
  total: number;
  status: string;
  paymentMethod: string;
  paymentStatus: string;
  createdAt: Date;
}

export interface TopProductResponse {
  productId: number;
  name: string;
  imageUrl: string | null;
  currentPrice: number | null;
  totalUnitsSold: number;
  totalSalesValue: number;
}
