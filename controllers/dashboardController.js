import { Product } from "../models/productModel.js";
import { StockMovement } from "../models/stockMovementModel.js";

export const dashboardPage = async (req, res) => {
  try {
    const [products, movements, recentMovements, movementCount] = await Promise.all([
      Product.findAll({
        where: { isActive: true },
        attributes: ["id", "name", "quantity", "reorderLevel", "sellingPrice", "expiryDate"]
      }),
      StockMovement.findAll({
        include: [{ model: Product, attributes: ["name", "sellingPrice"] }],
        order: [["createdAt", "ASC"]]
      }),
      StockMovement.findAll({
        include: [{ model: Product, attributes: ["name"] }],
        order: [["createdAt", "DESC"]],
        limit: 8
      }),
      StockMovement.count()
    ]);

    const lowStockCount = products.filter(
      (product) => Number(product.quantity) <= Number(product.reorderLevel)
    ).length;
    const outOfStockCount = products.filter((product) => Number(product.quantity) <= 0).length;
    const today = new Date();
    today.setUTCHours(0, 0, 0, 0);
    const todayValue = today.toISOString().slice(0, 10);
    const expirationWarningDate = new Date(today);
    expirationWarningDate.setUTCDate(expirationWarningDate.getUTCDate() + 30);
    const expirationWarningValue = expirationWarningDate.toISOString().slice(0, 10);
    const expiredCount = products.filter((product) => product.expiryDate && product.expiryDate < todayValue).length;
    const expiringCount = products.filter((product) => product.expiryDate
      && product.expiryDate >= todayValue
      && product.expiryDate <= expirationWarningValue).length;

    const salesByProduct = new Map();
    const salesByDay = new Map();
    const currentPeriodStart = new Date(today);
    currentPeriodStart.setUTCDate(currentPeriodStart.getUTCDate() - 7);
    const previousPeriodStart = new Date(currentPeriodStart);
    previousPeriodStart.setUTCDate(previousPeriodStart.getUTCDate() - 7);
    let totalRevenue = 0;
    let totalSales = 0;
    for (let index = 6; index >= 0; index -= 1) {
      const date = new Date(today);
      date.setUTCDate(date.getUTCDate() - index);
      salesByDay.set(date.toISOString().slice(0, 10), 0);
    }
    movements.forEach((movement) => {
      if (movement.type !== "stock_out") return;
      const item = movement.get({ plain: true });
      const quantity = Number(item.quantity);
      const price = Number(item.Product?.sellingPrice || 0);
      const revenue = quantity * price;
      totalSales += quantity;
      totalRevenue += revenue;
      const dateKey = new Date(item.createdAt).toISOString().slice(0, 10);
      if (salesByDay.has(dateKey)) salesByDay.set(dateKey, salesByDay.get(dateKey) + revenue);
      const productName = item.Product?.name || "Unknown product";
      const existing = salesByProduct.get(productName) || {
        name: productName,
        quantity: 0,
        revenue: 0,
        currentQuantity: 0,
        previousQuantity: 0
      };
      existing.quantity += quantity;
      existing.revenue += revenue;
      const movementDate = new Date(item.createdAt);
      if (movementDate >= currentPeriodStart) existing.currentQuantity += quantity;
      else if (movementDate >= previousPeriodStart) existing.previousQuantity += quantity;
      salesByProduct.set(productName, existing);
    });
    const salesChart = [...salesByDay.entries()].map(([date, revenue]) => ({
        date,
        label: new Date(`${date}T00:00:00.000Z`).toLocaleDateString("en-PH", {
          month: "short", day: "numeric", timeZone: "UTC"
        }),
        revenue,
        revenueDisplay: revenue.toLocaleString("en-PH", { minimumFractionDigits: 2, maximumFractionDigits: 2 })
      }));
    const salesChartIsSample = !salesChart.some((item) => item.revenue > 0);
    if (salesChartIsSample) {
      [300, 400, 400, 500, 400, 550, 700].forEach((revenue, index) => {
        salesChart[index].revenue = revenue;
        salesChart[index].revenueDisplay = revenue.toLocaleString("en-PH", {
          minimumFractionDigits: 2,
          maximumFractionDigits: 2
        });
      });
    }
    const maxRevenue = Math.max(...salesChart.map((item) => item.revenue), 1);
    const rawTickSize = maxRevenue / 4;
    const tickMagnitude = 10 ** Math.floor(Math.log10(rawTickSize));
    const tickStep = Math.ceil(rawTickSize / tickMagnitude) * tickMagnitude;
    const chartMax = tickStep * 4;
    const chartLeft = 72;
    const chartRight = 718;
    const chartTop = 28;
    const chartBottom = 270;
    const chartHeight = chartBottom - chartTop;
    const chartWidth = chartRight - chartLeft;
    const salesChartPoints = salesChart.map((item, index) => {
      const x = chartLeft + (chartWidth * index) / (salesChart.length - 1);
      const y = chartBottom - (item.revenue / chartMax) * chartHeight;
      item.x = Number(x.toFixed(2));
      item.y = Number(y.toFixed(2));
      return `${item.x},${item.y}`;
    }).join(" ");
    const salesChartYAxis = Array.from({ length: 5 }, (_, index) => {
      const value = tickStep * index;
      return {
        value: value.toLocaleString("en-PH", { maximumFractionDigits: 2 }),
        y: Number((chartBottom - (value / chartMax) * chartHeight).toFixed(2))
      };
    });
    const topProducts = [...salesByProduct.values()]
      .sort((a, b) => b.quantity - a.quantity)
      .slice(0, 5)
      .map((item) => ({
        ...item,
        quantityDisplay: item.quantity.toLocaleString("en-PH", { maximumFractionDigits: 2 }),
        revenueDisplay: item.revenue.toLocaleString("en-PH", { minimumFractionDigits: 2, maximumFractionDigits: 2 })
      }));
    const growthProducts = [...salesByProduct.values()]
      .sort((a, b) => b.quantity - a.quantity)
      .slice(0, 8)
      .map((item) => {
        const growth = item.previousQuantity > 0
          ? ((item.currentQuantity - item.previousQuantity) / item.previousQuantity) * 100
          : (item.currentQuantity > 0 ? 100 : 0);
        return {
          name: item.name,
          quantityDisplay: item.quantity.toLocaleString("en-PH", { maximumFractionDigits: 2 }),
          growthDisplay: `${growth >= 0 ? "+" : ""}${growth.toFixed(1)}%`,
          growthArrow: growth > 0 ? "↑" : growth < 0 ? "↓" : "→",
          isGrowthNeutral: growth === 0,
          isGrowthPositive: growth >= 0
        };
      });
    const expirationItems = products
      .filter((product) => product.expiryDate && product.expiryDate <= expirationWarningValue)
      .sort((a, b) => String(a.expiryDate).localeCompare(String(b.expiryDate)))
      .slice(0, 5)
      .map((product) => {
        const expired = product.expiryDate < todayValue;
        return {
          name: product.name,
          expiryDateDisplay: new Date(`${product.expiryDate}T00:00:00.000Z`).toLocaleDateString("en-PH", {
            year: "numeric", month: "short", day: "numeric", timeZone: "UTC"
          }),
          isExpired: expired
        };
      });

    res.render("overview", {
      title: "Dashboard",
      pageTitle: "Dashboard",
      displayName: req.session.userName || "StockTrack user",
      isDashboard: true,
      isAdmin: req.session.userRole === "admin",
      totalProducts: products.length,
      lowStockCount,
      outOfStockCount,
      movementCount,
      totalRevenueDisplay: totalRevenue.toLocaleString("en-PH", { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
      totalSalesDisplay: totalSales.toLocaleString("en-PH", { maximumFractionDigits: 2 }),
      expiredCount,
      expiringCount,
      salesChart,
      salesChartIsSample,
      salesChartPoints,
      salesChartYAxis,
      topProducts,
      hasTopProducts: topProducts.length > 0,
      growthProducts,
      hasGrowthProducts: growthProducts.length > 0,
      expirationItems,
      hasExpirationItems: expirationItems.length > 0,
      hasRecentMovements: recentMovements.length > 0,
      recentMovements: recentMovements.map((movement) => {
        const item = movement.get({ plain: true });
        item.movementLabel = item.type === "stock_in" ? "Stock received" : "Stock removed";
        item.quantityDisplay = Number(item.quantity).toLocaleString("en-PH", { maximumFractionDigits: 2 });
        item.dateDisplay = new Date(item.createdAt).toLocaleString("en-PH", {
          dateStyle: "medium",
          timeStyle: "short"
        });
        return item;
      })
    });
  } catch (error) {
    console.error("Failed to load StockTrack dashboard:", error);
    req.flash("error_msg", "Could not load the dashboard. Check the database connection and try again.");
    res.status(500).render("overview", {
      title: "Dashboard",
      pageTitle: "Dashboard",
      displayName: req.session.userName || "StockTrack user",
      isDashboard: true,
      isAdmin: req.session.userRole === "admin",
      totalProducts: 0,
      lowStockCount: 0,
      outOfStockCount: 0,
      movementCount: 0,
      hasRecentMovements: false,
      recentMovements: [],
      error_msg: ["Could not load the dashboard. Check the database connection and try again."]
    });
  }
};
