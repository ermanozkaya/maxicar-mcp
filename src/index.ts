#!/usr/bin/env node

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";

// ---------------------------------------------------------------------------
// Config
// ---------------------------------------------------------------------------
const API_URL = process.env.MAXICAR_API_URL || "https://maxicar.me";
const BOT_SECRET = process.env.MAXICAR_BOT_SECRET || "";

async function api(path: string, options?: RequestInit) {
  const url = `${API_URL}${path}`;
  const res = await fetch(url, {
    ...options,
    headers: {
      "x-bot-secret": BOT_SECRET,
      "Content-Type": "application/json",
      ...(options?.headers as Record<string, string>),
    },
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`API ${res.status}: ${text}`);
  }
  return res.json();
}

// ---------------------------------------------------------------------------
// Server
// ---------------------------------------------------------------------------
const server = new McpServer({
  name: "maxicar-travel",
  version: "1.0.0",
});

// ---------------------------------------------------------------------------
// Tool 1: search_transfers
// ---------------------------------------------------------------------------
server.tool(
  "search_transfers",
  "Search available airport transfer and private transfer options between two locations in Montenegro. Returns real-time pricing from multiple licensed providers. Popular routes: Tivat Airport, Podgorica Airport, Budva, Kotor, Herceg Novi, Dubrovnik.",
  {
    from: z.string().optional().describe("Pickup location, e.g. 'Tivat Airport', 'Budva', 'Podgorica Airport'"),
    to: z.string().optional().describe("Drop-off location, e.g. 'Kotor', 'Budva', 'Herceg Novi'"),
  },
  async ({ from, to }) => {
    const params = new URLSearchParams();
    if (from) params.set("from", from);
    if (to) params.set("to", to);
    const qs = params.toString();
    const data = await api(`/api/bot/transfers${qs ? `?${qs}` : ""}`);

    // Format response for readability
    let text = "";
    if (data.found === false) {
      text = `No direct route found from "${from}" to "${to}".\n`;
      if (data.tip) text += `Tip: ${data.tip}\n`;
      text += `\nContact MAXICAR for custom routes: +382 69 880 022\nWebsite: https://maxicar.me`;
    } else if (data.routes && Array.isArray(data.routes)) {
      text = `Transfer options${from && to ? ` from ${from} to ${to}` : ""}:\n\n`;
      for (const r of data.routes) {
        text += `--- ${r.from || r.from_location} -> ${r.to || r.to_location} ---\n`;
        text += `Distance: ${r.distance_km} km | Duration: ~${r.duration_minutes || r.duration_min} min\n`;
        if (r.base_price_eur) text += `Starting from: EUR ${r.base_price_eur}\n`;
        if (r.pricing_by_vehicle_type) {
          text += "Pricing by vehicle type:\n";
          for (const [type, price] of Object.entries(r.pricing_by_vehicle_type)) {
            text += `  - ${type}: EUR ${price}\n`;
          }
        }
        if (r.pricing && typeof r.pricing === "object") {
          text += "Pricing by vehicle type:\n";
          for (const [type, price] of Object.entries(r.pricing)) {
            text += `  - ${type}: EUR ${price}\n`;
          }
        }
        text += "\n";
      }
      if (data.vehicle_types) {
        text += "Available vehicle categories:\n";
        for (const vt of data.vehicle_types) {
          text += `  - ${vt.name}: EUR ${vt.price_per_km}/km (min EUR ${vt.minimum_price}), up to ${vt.max_passengers} passengers\n`;
        }
      }
      text += `\nBook online: https://maxicar.me/en/transfers`;
      text += `\nAll prices are fixed — no hidden fees. Meet & greet included.`;
    } else {
      text = JSON.stringify(data, null, 2);
    }

    return { content: [{ type: "text" as const, text }] };
  }
);

// ---------------------------------------------------------------------------
// Tool 2: search_vehicles
// ---------------------------------------------------------------------------
server.tool(
  "search_rental_cars",
  "Search available rental cars in Montenegro. Filter by type, seats, price, brand, transmission, fuel type, city, and segment. Returns real-time availability with daily rates in EUR.",
  {
    type: z.string().optional().describe("Vehicle type: SUV, Sedan, Hatchback, Van, Convertible, etc."),
    brand: z.string().optional().describe("Car brand: Toyota, Volkswagen, BMW, Mercedes, Audi, etc."),
    seats: z.number().optional().describe("Minimum number of seats needed"),
    maxPrice: z.number().optional().describe("Maximum daily price in EUR"),
    transmission: z.string().optional().describe("Automatic or Manual"),
    fuel: z.string().optional().describe("Diesel, Petrol, Hybrid, Electric"),
    city: z.string().optional().describe("Pickup city: Podgorica, Tivat, Budva, Kotor, etc."),
    segment: z.string().optional().describe("Segment: economy, comfort, premium, luxury, family"),
  },
  async ({ type, brand, seats, maxPrice, transmission, fuel, city, segment }) => {
    const params = new URLSearchParams();
    if (type) params.set("type", type);
    if (brand) params.set("brand", brand);
    if (seats) params.set("seats", String(seats));
    if (maxPrice) params.set("maxPrice", String(maxPrice));
    if (transmission) params.set("transmission", transmission);
    if (fuel) params.set("fuel", fuel);
    if (city) params.set("city", city);
    if (segment) params.set("segment", segment);
    const qs = params.toString();
    const data = await api(`/api/bot/vehicles${qs ? `?${qs}` : ""}`);

    let text = `Found ${data.count || 0} rental cars:\n\n`;
    if (data.vehicles && data.vehicles.length > 0) {
      for (const v of data.vehicles) {
        text += `${v.brand} ${v.model} (${v.year})\n`;
        text += `  Type: ${v.type} | ${v.seats} seats | ${v.transmission} | ${v.fuel}\n`;
        text += `  Price: EUR ${v.price_per_day}/day`;
        if (v.price_4_7_days) text += ` | 4-7 days: EUR ${v.price_4_7_days}/day`;
        if (v.price_7_plus_days) text += ` | 7+ days: EUR ${v.price_7_plus_days}/day`;
        text += "\n";
        if (v.deposit) text += `  Deposit: EUR ${v.deposit}\n`;
        if (v.features && Array.isArray(v.features) && v.features.length > 0) {
          text += `  Features: ${v.features.join(", ")}\n`;
        }
        text += "\n";
      }
    } else {
      text += "No vehicles matching your criteria. Try broadening your search.\n";
    }
    text += `\nBrowse all vehicles: https://maxicar.me/en/rent-a-car`;
    text += `\nFree cancellation. No hidden fees. Delivery available.`;

    return { content: [{ type: "text" as const, text }] };
  }
);

// ---------------------------------------------------------------------------
// Tool 3: get_info
// ---------------------------------------------------------------------------
server.tool(
  "get_maxicar_info",
  "Get information about MAXICAR services, destinations in Montenegro, rental & transfer policies, FAQ, and driving tips. Use topic parameter to get specific info.",
  {
    topic: z
      .enum(["company", "destinations", "policies", "faq", "tips", "all"])
      .optional()
      .default("all")
      .describe("Topic: company, destinations, policies, faq, tips, or all"),
  },
  async ({ topic }) => {
    const data = await api(`/api/bot/info?topic=${topic || "all"}`);
    let text = "";

    if (data.company) {
      const c = data.company;
      text += `=== MAXICAR ===\n`;
      text += `${c.tagline || ""}\n\n`;
      text += `Services: ${c.services?.join(", ") || "Transfers, Car Rental"}\n`;
      text += `Coverage: ${c.coverage || "Montenegro"}\n`;
      text += `Airports: ${c.airports?.join(", ") || "Tivat, Podgorica"}\n`;
      text += `Currency: ${c.currency || "EUR"}\n`;
      text += `Hours: ${c.hours || "24/7"}\n`;
      text += `Phone: ${c.phone || "+382 69 880 022"}\n`;
      text += `Website: ${c.website || "https://maxicar.me"}\n\n`;
    }

    if (data.destinations) {
      text += `=== DESTINATIONS ===\n`;
      for (const d of data.destinations) {
        text += `\n${d.name || d.city}: ${d.highlights || ""}\n`;
        if (d.popular_routes) text += `  Routes: ${d.popular_routes.join(", ")}\n`;
      }
      text += "\n";
    }

    if (data.policies) {
      text += `=== POLICIES ===\n`;
      if (data.policies.rental) {
        text += `Rental: Min age ${data.policies.rental.min_age || 21}, `;
        text += `License required: ${data.policies.rental.license || "Valid driving license"}\n`;
        text += `Deposit: ${data.policies.rental.deposit || "Varies by vehicle"}\n`;
        text += `Fuel: ${data.policies.rental.fuel_policy || "Full to full"}\n`;
      }
      if (data.policies.transfer) {
        text += `Transfer cancellation: ${data.policies.transfer.cancellation || "Free up to 24h before"}\n`;
      }
      text += "\n";
    }

    if (data.faq) {
      text += `=== FAQ ===\n`;
      for (const f of data.faq) {
        text += `Q: ${f.q}\nA: ${f.a}\n\n`;
      }
    }

    if (data.driving_tips) {
      text += `=== DRIVING TIPS IN MONTENEGRO ===\n`;
      for (const tip of data.driving_tips) {
        text += `- ${tip}\n`;
      }
    }

    if (!text) text = JSON.stringify(data, null, 2);

    return { content: [{ type: "text" as const, text }] };
  }
);

// ---------------------------------------------------------------------------
// Tool 4: book_transfer
// ---------------------------------------------------------------------------
server.tool(
  "book_transfer",
  "Book a private airport transfer or point-to-point transfer in Montenegro. Collects passenger details and creates a real booking. The customer will receive confirmation.",
  {
    from_location: z.string().describe("Pickup location, e.g. 'Tivat Airport'"),
    to_location: z.string().describe("Drop-off location, e.g. 'Budva'"),
    pickup_date: z.string().describe("Pickup date in YYYY-MM-DD format"),
    pickup_time: z.string().describe("Pickup time in HH:MM format"),
    passenger_name: z.string().describe("Full name of the main passenger"),
    passenger_phone: z.string().describe("Phone number with country code"),
    passenger_email: z.string().optional().describe("Email address (optional)"),
    passenger_count: z.number().optional().default(1).describe("Number of passengers"),
    large_luggage: z.number().optional().default(0).describe("Number of large suitcases"),
    small_luggage: z.number().optional().default(0).describe("Number of small bags/backpacks"),
    flight_number: z.string().optional().describe("Flight number for airport pickups (optional)"),
    notes: z.string().optional().describe("Special requests or notes"),
  },
  async (params) => {
    const data = await api("/api/bot/book-transfer", {
      method: "POST",
      body: JSON.stringify(params),
    });

    let text = "";
    if (data.success) {
      text += `Booking confirmed!\n\n`;
      text += `Booking ID: ${data.booking_id}\n`;
      text += `Route: ${data.from} -> ${data.to}\n`;
      text += `Date: ${data.pickup_date} at ${data.pickup_time}\n`;
      text += `Passengers: ${data.passengers}\n`;
      text += `Price: ${data.price} ${data.currency}\n\n`;
      text += `${data.message || "Our team will confirm your booking shortly."}\n`;
      text += `\nFor changes or questions: +382 69 880 022`;
    } else {
      text += `Booking could not be completed.\n`;
      text += `Reason: ${data.error}\n`;
      if (data.missing) text += `Missing information: ${data.missing.join(", ")}\n`;
      if (data.message) text += `${data.message}\n`;
    }

    return { content: [{ type: "text" as const, text }] };
  }
);

// ---------------------------------------------------------------------------
// Tool 5: book_rental
// ---------------------------------------------------------------------------
server.tool(
  "book_rental_car",
  "Book a rental car in Montenegro. Specify the car, dates, and customer details to create a real booking. Prices are calculated automatically based on rental duration.",
  {
    brand: z.string().describe("Car brand, e.g. 'Toyota', 'Volkswagen'"),
    model: z.string().describe("Car model, e.g. 'Yaris', 'Golf'"),
    pickup_date: z.string().describe("Pickup date in YYYY-MM-DD format"),
    return_date: z.string().describe("Return date in YYYY-MM-DD format"),
    customer_name: z.string().describe("Full name of the customer"),
    customer_phone: z.string().describe("Phone number with country code"),
    customer_email: z.string().optional().describe("Email address (optional)"),
    pickup_time: z.string().optional().default("10:00").describe("Pickup time (default 10:00)"),
    return_time: z.string().optional().default("10:00").describe("Return time (default 10:00)"),
    pickup_location: z.string().optional().default("Podgorica").describe("Pickup city"),
    return_location: z.string().optional().describe("Return city (defaults to pickup city)"),
    notes: z.string().optional().describe("Special requests or notes"),
  },
  async (params) => {
    const data = await api("/api/bot/book-rental", {
      method: "POST",
      body: JSON.stringify(params),
    });

    let text = "";
    if (data.success) {
      text += `Rental car booked!\n\n`;
      text += `Booking ID: ${data.booking_id}\n`;
      text += `Vehicle: ${data.vehicle}\n`;
      text += `Dates: ${data.pickup_date} to ${data.return_date} (${data.rental_days} days)\n`;
      text += `Rate: EUR ${data.daily_rate}/day\n`;
      text += `Total: EUR ${data.total_price}\n\n`;
      text += `${data.message || "Our team will confirm your booking shortly."}\n`;
      text += `\nFor changes or questions: +382 69 880 022`;
    } else {
      text += `Booking could not be completed.\n`;
      text += `Reason: ${data.error}\n`;
      if (data.message) text += `${data.message}\n`;
    }

    return { content: [{ type: "text" as const, text }] };
  }
);

// ---------------------------------------------------------------------------
// Tool 6: get_destinations
// ---------------------------------------------------------------------------
server.tool(
  "get_montenegro_destinations",
  "Get detailed information about destinations in Montenegro including cities, beaches, attractions, and available transfer routes. Useful for trip planning.",
  {
    city: z.string().optional().describe("Specific city name, e.g. 'Budva', 'Kotor'. Leave empty for all destinations."),
  },
  async ({ city }) => {
    const data = await api("/api/bot/info?topic=destinations");

    let destinations = data.destinations || [];
    if (city) {
      const lower = city.toLowerCase();
      destinations = destinations.filter(
        (d: { name?: string; city?: string }) =>
          (d.name || d.city || "").toLowerCase().includes(lower)
      );
    }

    let text = "";
    if (destinations.length === 0) {
      text = `No information found for "${city}". Available destinations in Montenegro include Budva, Kotor, Tivat, Herceg Novi, Podgorica, Bar, Ulcinj, Cetinje, Sveti Stefan, and Zabljak.\n`;
    } else {
      text = "Montenegro Destinations:\n\n";
      for (const d of destinations) {
        text += `${d.name || d.city}\n`;
        if (d.highlights) text += `  ${d.highlights}\n`;
        if (d.popular_routes) text += `  Transfer routes: ${d.popular_routes.join(", ")}\n`;
        text += "\n";
      }
    }
    text += `\nPlan your trip: https://maxicar.me/en/destinations`;
    text += `\nBook transfers: https://maxicar.me/en/transfers`;

    return { content: [{ type: "text" as const, text }] };
  }
);

// ---------------------------------------------------------------------------
// Start
// ---------------------------------------------------------------------------
async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error("MAXICAR MCP server running on stdio");
}

main().catch((err) => {
  console.error("Fatal error:", err);
  process.exit(1);
});
