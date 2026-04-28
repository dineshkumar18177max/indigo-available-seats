
import express from "express";
import cors from "cors";
import axios from "axios";
const express = require("express");
const app = express();
app.use(cors());

const app = express();
app.use(express.json());

const TOKEN_URL = 'https://api-uat-session-skyplus6e.goindigo.in/v1/token/create';
const FLIGHT_SEARCH_URL = 'https://api-uat-flight-skyplus6e.goindigo.in/v1/flight/search';
const FLIGHT_SELL_URL = 'https://api-uat-flight-skyplus6e.goindigo.in/v1/flight/sell';
const SEAT_MAP_URL = 'https://api-uat-seat-selection-skyplus6e.goindigo.in/v1/seat/getentireseats';

const BASE_HEADERS = {
  accept: '*/*',
  'accept-language': 'en-US,en;q=0.9',
  'content-type': 'application/json',
  origin: 'https://s6web-uat.goindigo.in',
  referer: 'https://s6web-uat.goindigo.in/',
  'user-agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/146.0.0.0 Safari/537.36 Edg/146.0.0.0',
};

// ─── API Helpers ────────────────────────────────────────────────

async function getToken() {
  const response = await axios.post(
    TOKEN_URL,
    { strToken: '', subscriptionKey: 'S9pIpbp4QxCTs98Nzrmy0A==' },
    { headers: { ...BASE_HEADERS, user_key: 'f66f69152df6317d860f2343fc42286e' } }
  );
  return response.data.data.token.token;
}

async function searchFlights(token, origin, destination, date) {
  const response = await axios.post(
    FLIGHT_SEARCH_URL,
    {
      codes: { currency: 'INR', promotionCode: '' },
      criteria: [
        {
          dates: { beginDate: date },
          flightFilters: { type: 'All' },
          stations: {
            originStationCodes: [origin],
            destinationStationCodes: [destination],
          },
        },
      ],
      passengers: {
        residentCountry: 'IN',
        types: [{ count: 1, discountCode: '', type: 'ADT' }],
      },
      taxesAndFees: 'TaxesAndFees',
      tripCriteria: 'oneWay',
      isRedeemTransaction: false,
    },
    {
      headers: {
        ...BASE_HEADERS,
        authorization: token,
        user_key: '59d9745494e1d91f460096343aa04e3f',
      },
    }
  );
  return response.data;
}

async function sellFlight(token, journeyKey, fareAvailabilityKey) {
  const response = await axios.post(
    FLIGHT_SELL_URL,
    {
      preventOverlap: true,
      suppressPassengerAgeValidation: true,
      vaxDoseNo: '',
      sourceOrganization: '',
      keys: [{ journeyKey, fareAvailabilityKey, standbyPriorityCode: '', inventoryControl: 'HoldSpace' }],
      passengers: {
        residentCountry: '',
        types: [{ count: 1, discountCode: '', type: 'ADT' }],
      },
      infantCount: 0,
      currencyCode: 'INR',
      promotionCode: '',
      loyaltyRequest: {
        loyaltyPromoCode: '',
        isRedeemTransaction: false,
        cashPercentage: 100,
        milesPercentage: 0,
      },
    },
    {
      headers: {
        ...BASE_HEADERS,
        authorization: token,
        user_key: '59d9745494e1d91f460096343aa04e3f',
      },
    }
  );
  return response.data;
}

async function getSeatMap(token) {
  const response = await axios.get(SEAT_MAP_URL, {
    headers: {
      ...BASE_HEADERS,
      authorization: token,
      user_key: '5dd708e8626c83974189275f30faab7e',
    },
  });
  return response.data;
}

// ─── Flight Number Matching ──────────────────────────────────────

/**
 * Finds a journey that matches the given flight number.
 * journeyKey typically looks like: "6E 234~DEL~GOI~20250429T0600~..."
 * segments[0].identifier.identifier also holds the flight number.
 */
function findJourneyByFlightNumber(journeys, flightNumber) {
  const normalized = flightNumber.trim().toUpperCase().replace(/\s+/g, '');

  return journeys.find((journey) => {
    // Check each segment's flight identifier
    const segments = journey.segments ?? [];
    return segments.some((segment) => {
      const identifier = segment?.identifier?.identifier ?? '';
      const segmentNormalized = identifier.trim().toUpperCase().replace(/\s+/g, '');
      return segmentNormalized === normalized;
    });
  }) ?? null;
}

// ─── Seat Parsing Helpers (unchanged) ───────────────────────────

function parseSeatList(seatString) {
  if (!seatString) return [];
  return seatString.split(',').map((seat) => seat.trim()).filter(Boolean);
}

function getJourneyCategoryEntry(categoryBucket, journeyKey) {
  if (!categoryBucket) return null;
  const buckets = Array.isArray(categoryBucket) ? categoryBucket : [categoryBucket];

  for (const bucket of buckets) {
    if (bucket && typeof bucket === 'object' && journeyKey && bucket[journeyKey]) {
      return bucket[journeyKey];
    }
  }
  for (const bucket of buckets) {
    if (bucket && typeof bucket === 'object') {
      const firstValue = Object.values(bucket)[0];
      if (firstValue && typeof firstValue === 'object') return firstValue;
    }
  }
  return null;
}

function buildCategorySummary(categoryBucket, journeyKey) {
  const entry = getJourneyCategoryEntry(categoryBucket, journeyKey);
  const seats = parseSeatList(entry?.seats);
  return {
    totalAvailable: Number(entry?.count ?? seats.length),
    minPrice: entry?.minPrice ?? null,
    maxPrice: entry?.maxPrice ?? null,
    seats,
  };
}

function buildSeatAvailabilityFromCategory(seatData, journeyKey) {
  const category = seatData?.data?.category;
  if (!category) return null;
  const primarySeatMap = seatData?.data?.seatMaps?.[0]?.seatMap;

  return {
    aircraft: primarySeatMap?.name ?? null,
    departureStation: primarySeatMap?.departureStation ?? null,
    arrivalStation: primarySeatMap?.arrivalStation ?? null,
    totalAvailable: buildCategorySummary(category.allSeats, journeyKey).totalAvailable,
    seats: buildCategorySummary(category.allSeats, journeyKey).seats,
    categories: {
      free: buildCategorySummary(category.freeSeat, journeyKey),
      standard: buildCategorySummary(category.standardSeat, journeyKey),
      xl: buildCategorySummary(category.xlSeat, journeyKey),
      apple: buildCategorySummary(category.appleSeats, journeyKey),
    },
    compartments: [],
  };
}

function buildSeatAvailabilityFromSeatMap(seatData) {
  const seatMaps = seatData?.data?.seatMaps ?? [];

  return seatMaps.map((seatMapEntry) => {
    const map = seatMapEntry.seatMap;
    const compartments = Object.values(map?.decks?.[1]?.compartments ?? {}).map((compartment) => {
      const seats = (compartment.units ?? [])
        .filter(
          (unit) =>
            unit.assignable === true &&
            unit.type === 1 &&
            unit.availability === 5 &&
            typeof unit.designator === 'string' &&
            !unit.designator.startsWith('$')
        )
        .map((unit) => unit.designator);

      return { compartment: compartment.designator, totalAvailable: seats.length, seats };
    });

    const allSeats = compartments.flatMap((c) => c.seats);

    return {
      aircraft: map?.name ?? null,
      departureStation: map?.departureStation ?? null,
      arrivalStation: map?.arrivalStation ?? null,
      totalAvailable: allSeats.length,
      seats: allSeats,
      compartments,
    };
  });
}

// ─── Route ──────────────────────────────────────────────────────

/**
 * GET /available-seats
 * Query params:
 *   flightNumber  — e.g. "6E234" or "6E 234"  (required)
 *   departure     — IATA code, e.g. "DEL"       (required)
 *   arrival       — IATA code, e.g. "GOI"       (required)
 *   date          — YYYY-MM-DD (optional, defaults to tomorrow)
 */
app.get('/available-seats', async (req, res) => {
  const { flightNumber, departure, arrival, date } = req.query;

  // ── Validate inputs ──
  if (!flightNumber || !departure || !arrival) {
    return res.status(400).json({
      error: 'Missing required query params: flightNumber, departure, arrival',
      example: '/available-seats?flightNumber=6E234&departure=DEL&arrival=GOI&date=2025-04-29',
    });
  }

  const searchDate = date || (() => {
    const d = new Date();
    d.setDate(d.getDate() + 1);
    return d.toISOString().split('T')[0];
  })();

  try {
    const token = await getToken();

    // Search flights for the departure → arrival route
    const flightData = await searchFlights(token, departure.toUpperCase(), arrival.toUpperCase(), searchDate);
    const journeys = flightData?.data?.trips?.[0]?.journeysAvailable;

    if (!journeys || journeys.length === 0) {
      return res.status(404).json({
        error: `No flights found for ${departure} → ${arrival} on ${searchDate}.`,
      });
    }

    // ── Find the specific flight by number ──
    const matchedJourney = findJourneyByFlightNumber(journeys, flightNumber);

    if (!matchedJourney) {
      const available = journeys.flatMap((j) =>
        (j.segments ?? []).map((s) => s?.identifier?.identifier)
      ).filter(Boolean);

      return res.status(404).json({
        error: `Flight ${flightNumber} not found on ${departure} → ${arrival} on ${searchDate}.`,
        availableFlights: available,
      });
    }

    if (matchedJourney.isSold) {
      return res.status(409).json({
        error: `Flight ${flightNumber} is sold out.`,
      });
    }

    const journeyKey = matchedJourney.journeyKey;
    const fareAvailabilityKey = matchedJourney.passengerFares?.[0]?.fareAvailabilityKey;

    if (!journeyKey || !fareAvailabilityKey) {
      return res.status(500).json({
        error: 'Could not extract journey key or fare key for the matched flight.',
      });
    }

    await sellFlight(token, journeyKey, fareAvailabilityKey);

    const seatData = await getSeatMap(token);
    const seatMaps = seatData?.data?.seatMaps ?? [];
    const categoryAvailability = buildSeatAvailabilityFromCategory(seatData, journeyKey);

    return res.json({
      flightNumber: flightNumber.toUpperCase().replace(/\s+/g, ''),
      route: `${departure.toUpperCase()} → ${arrival.toUpperCase()}`,
      date: searchDate,
      flightDetails: {
        journeyKey,
        departure: matchedJourney.designator?.departure,
        arrival: matchedJourney.designator?.arrival,
        flightType: matchedJourney.flightType,
        stops: matchedJourney.stops,
      },
      seatAvailability:
        categoryAvailability ??
        buildSeatAvailabilityFromSeatMap(seatData)[0] ?? {
          aircraft: seatMaps[0]?.seatMap?.name ?? null,
          departureStation: seatMaps[0]?.seatMap?.departureStation ?? departure,
          arrivalStation: seatMaps[0]?.seatMap?.arrivalStation ?? arrival,
          totalAvailable: 0,
          seats: [],
          compartments: [],
        },
    });
  } catch (err) {
    console.error('Error in /available-seats:', err.response?.data ?? err.message);
    return res.status(500).json({ error: err.response?.data ?? err.message });
  }
});

const PORT = process.env.PORT || 5000;
app.listen(PORT, () => {
  console.log(`Server running → http://localhost:${PORT}/available-seats`);
});