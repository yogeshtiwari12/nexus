import "dotenv/config";
import {
  BookingStatus,
  Department,
  PaymentStatus,
  Role,
  RoomStatus,
  RoomType,
  TaskPriority,
  TaskStatus,
} from "@prisma/client";
import { prisma } from "../src/db";
import { hashPassword } from "../src/auth";

const DEFAULT_DEMO_PASSWORD = process.env.DEMO_SEED_PASSWORD || "Hotel@123";

function dateFromToday(offsetDays: number): Date {
  const now = new Date();
  const utc = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + offsetDays);
  return new Date(utc);
}

function dob(iso: string): Date {
  return new Date(`${iso}T00:00:00.000Z`);
}

interface SeedUser {
  email: string;
  name: string;
  role: Role;
  department: Department | null;
  phone: string;
  address: string;
  city: string;
  country: string;
  idProofType: string;
  idProofNumber: string;
  preferences: string | null;
  vipTier: string;
  emergencyContact: string;
  dateOfBirth: Date;
}

const DEMO_USERS: SeedUser[] = [
  // Staff & Admin
  {
    email: "rohit.manager@nexushotel.in",
    name: "Rohit Sharma",
    role: Role.ADMIN,
    department: Department.MANAGEMENT,
    phone: "+91-9820101101",
    address: "14 Marine Drive",
    city: "Mumbai",
    country: "India",
    idProofType: "PAN",
    idProofNumber: "ABCPS1101K",
    preferences: null,
    vipTier: "STANDARD",
    emergencyContact: "+91-9820101199",
    dateOfBirth: dob("1986-04-12"),
  },
  {
    email: "priya.desk@nexushotel.in",
    name: "Priya Nair",
    role: Role.STAFF,
    department: Department.FRONT_DESK,
    phone: "+91-9845202202",
    address: "88 Indiranagar 100ft Rd",
    city: "Bengaluru",
    country: "India",
    idProofType: "AADHAAR",
    idProofNumber: "4512-8821-2202",
    preferences: null,
    vipTier: "STANDARD",
    emergencyContact: "+91-9845202299",
    dateOfBirth: dob("1994-09-23"),
  },
  {
    email: "amit.desk@nexushotel.in",
    name: "Amit Verma",
    role: Role.STAFF,
    department: Department.FRONT_DESK,
    phone: "+91-9811303303",
    address: "22 Connaught Place",
    city: "New Delhi",
    country: "India",
    idProofType: "AADHAAR",
    idProofNumber: "7612-3390-3303",
    preferences: null,
    vipTier: "STANDARD",
    emergencyContact: "+91-9811303399",
    dateOfBirth: dob("1993-01-17"),
  },
  {
    email: "sunita.hk@nexushotel.in",
    name: "Sunita Devi",
    role: Role.STAFF,
    department: Department.HOUSEKEEPING,
    phone: "+91-9711404404",
    address: "55 Lajpat Nagar II",
    city: "New Delhi",
    country: "India",
    idProofType: "AADHAAR",
    idProofNumber: "3120-7745-4404",
    preferences: null,
    vipTier: "STANDARD",
    emergencyContact: "+91-9711404499",
    dateOfBirth: dob("1990-06-08"),
  },
  {
    email: "rakesh.hk@nexushotel.in",
    name: "Rakesh Yadav",
    role: Role.STAFF,
    department: Department.HOUSEKEEPING,
    phone: "+91-9829505505",
    address: "19 Vaishali Nagar",
    city: "Jaipur",
    country: "India",
    idProofType: "DRIVING_LICENSE",
    idProofNumber: "RJ14-2019005505",
    preferences: null,
    vipTier: "STANDARD",
    emergencyContact: "+91-9829505599",
    dateOfBirth: dob("1992-11-30"),
  },
  {
    email: "vikram.maint@nexushotel.in",
    name: "Vikram Singh",
    role: Role.STAFF,
    department: Department.MAINTENANCE,
    phone: "+91-9828606606",
    address: "71 Malviya Nagar",
    city: "Jaipur",
    country: "India",
    idProofType: "DRIVING_LICENSE",
    idProofNumber: "RJ14-2017006606",
    preferences: null,
    vipTier: "STANDARD",
    emergencyContact: "+91-9828606699",
    dateOfBirth: dob("1988-03-19"),
  },

  // Guests with rich KYC/profile details
  {
    email: "ananya.iyer@nexushotel.in",
    name: "Ananya Iyer",
    role: Role.GUEST,
    department: null,
    phone: "+91-9900112233",
    address: "42 Koramangala 4th Block",
    city: "Bengaluru",
    country: "India",
    idProofType: "PASSPORT",
    idProofNumber: "P8923410",
    preferences: "High floor, pure veg meals, late checkout",
    vipTier: "VIP",
    emergencyContact: "+91-9900112200",
    dateOfBirth: dob("1991-05-14"),
  },
  {
    email: "karan.mehta@nexushotel.in",
    name: "Karan Mehta",
    role: Role.GUEST,
    department: null,
    phone: "+91-9820445566",
    address: "110 Bandra West, Pali Hill",
    city: "Mumbai",
    country: "India",
    idProofType: "AADHAAR",
    idProofNumber: "5489-1203-5566",
    preferences: "King bed, quiet corner room, black coffee",
    vipTier: "GOLD",
    emergencyContact: "+91-9820445500",
    dateOfBirth: dob("1989-10-02"),
  },
  {
    email: "meera.kapoor@nexushotel.in",
    name: "Meera Kapoor",
    role: Role.GUEST,
    department: null,
    phone: "+91-9810778899",
    address: "18 Vasant Vihar",
    city: "New Delhi",
    country: "India",
    idProofType: "PAN",
    idProofNumber: "BDFPK8899R",
    preferences: "Extra pillows, herbal tea, early housekeeping",
    vipTier: "GOLD",
    emergencyContact: "+91-9810778800",
    dateOfBirth: dob("1995-02-26"),
  },
  {
    email: "arjun.reddy@nexushotel.in",
    name: "Arjun Reddy",
    role: Role.GUEST,
    department: null,
    phone: "+91-9849123456",
    address: "7 Jubilee Hills Rd 36",
    city: "Hyderabad",
    country: "India",
    idProofType: "DRIVING_LICENSE",
    idProofNumber: "TS09-2020003456",
    preferences: "Early check-in, airport pickup",
    vipTier: "SILVER",
    emergencyContact: "+91-9849123400",
    dateOfBirth: dob("1990-12-11"),
  },
  {
    email: "neha.joshi@nexushotel.in",
    name: "Neha Joshi",
    role: Role.GUEST,
    department: null,
    phone: "+91-9823654321",
    address: "33 Baner Road",
    city: "Pune",
    country: "India",
    idProofType: "AADHAAR",
    idProofNumber: "6634-9087-4321",
    preferences: "Non-smoking room, pool view",
    vipTier: "STANDARD",
    emergencyContact: "+91-9823654300",
    dateOfBirth: dob("1996-07-04"),
  },
  {
    email: "dev.malhotra@nexushotel.in",
    name: "Dev Malhotra",
    role: Role.GUEST,
    department: null,
    phone: "+91-9829098765",
    address: "5 C-Scheme Ashok Marg",
    city: "Jaipur",
    country: "India",
    idProofType: "PASSPORT",
    idProofNumber: "N7745129",
    preferences: "Suite setup, butler service, Jain breakfast",
    vipTier: "VIP",
    emergencyContact: "+91-9829098700",
    dateOfBirth: dob("1984-08-21"),
  },
  {
    email: "pooja.bansal@nexushotel.in",
    name: "Pooja Bansal",
    role: Role.GUEST,
    department: null,
    phone: "+91-9825345678",
    address: "92 Satellite Road",
    city: "Ahmedabad",
    country: "India",
    idProofType: "AADHAAR",
    idProofNumber: "2190-5432-5678",
    preferences: "Twin beds, breakfast included",
    vipTier: "SILVER",
    emergencyContact: "+91-9825345600",
    dateOfBirth: dob("1993-03-09"),
  },
  {
    email: "siddharth.rao@nexushotel.in",
    name: "Siddharth Rao",
    role: Role.GUEST,
    department: null,
    phone: "+91-9840876543",
    address: "61 Adyar 2nd Avenue",
    city: "Chennai",
    country: "India",
    idProofType: "DRIVING_LICENSE",
    idProofNumber: "TN07-2021006543",
    preferences: "Ergonomic desk, high-speed Wi-Fi",
    vipTier: "STANDARD",
    emergencyContact: "+91-9840876500",
    dateOfBirth: dob("1997-01-29"),
  },
];

const DEMO_ROOMS: Array<{
  roomNumber: string;
  type: RoomType;
  status: RoomStatus;
  pricePerNight: number;
  floor: number;
}> = [
  { roomNumber: "R301", type: RoomType.STANDARD, status: RoomStatus.AVAILABLE, pricePerNight: 3500, floor: 3 },
  { roomNumber: "R302", type: RoomType.STANDARD, status: RoomStatus.OCCUPIED, pricePerNight: 3500, floor: 3 },
  { roomNumber: "R303", type: RoomType.DELUXE, status: RoomStatus.OCCUPIED, pricePerNight: 5500, floor: 3 },
  { roomNumber: "R304", type: RoomType.DELUXE, status: RoomStatus.CLEANING, pricePerNight: 5500, floor: 3 },
  { roomNumber: "R305", type: RoomType.DELUXE, status: RoomStatus.AVAILABLE, pricePerNight: 5800, floor: 3 },
  { roomNumber: "R306", type: RoomType.STANDARD, status: RoomStatus.MAINTENANCE, pricePerNight: 3600, floor: 3 },
  { roomNumber: "R401", type: RoomType.SUITE, status: RoomStatus.OCCUPIED, pricePerNight: 11500, floor: 4 },
  { roomNumber: "R402", type: RoomType.SUITE, status: RoomStatus.AVAILABLE, pricePerNight: 12000, floor: 4 },
  { roomNumber: "R403", type: RoomType.SUITE, status: RoomStatus.CLEANING, pricePerNight: 11800, floor: 4 },
  { roomNumber: "R404", type: RoomType.DELUXE, status: RoomStatus.AVAILABLE, pricePerNight: 6200, floor: 4 },
];

const DEMO_BOOKINGS: Array<{
  bookingCode: string;
  guestEmail: string;
  roomNumber: string;
  inOffset: number;
  outOffset: number;
  guestsCount: number;
  status: BookingStatus;
  paymentStatus: PaymentStatus;
  totalAmount: number;
  specialRequests: string | null;
}> = [
  {
    bookingCode: "B101",
    guestEmail: "ananya.iyer@nexushotel.in",
    roomNumber: "R401",
    inOffset: -1,
    outOffset: 3,
    guestsCount: 2,
    status: BookingStatus.CHECKED_IN,
    paymentStatus: PaymentStatus.PAID,
    totalAmount: 46000,
    specialRequests: "Fruit basket & late 3 PM checkout",
  },
  {
    bookingCode: "B102",
    guestEmail: "karan.mehta@nexushotel.in",
    roomNumber: "R303",
    inOffset: -2,
    outOffset: 1,
    guestsCount: 2,
    status: BookingStatus.CHECKED_IN,
    paymentStatus: PaymentStatus.PAID,
    totalAmount: 16500,
    specialRequests: "Quiet corner room, extra towel set",
  },
  {
    bookingCode: "B103",
    guestEmail: "neha.joshi@nexushotel.in",
    roomNumber: "R302",
    inOffset: 0,
    outOffset: 2,
    guestsCount: 1,
    status: BookingStatus.CHECKED_IN,
    paymentStatus: PaymentStatus.PENDING,
    totalAmount: 7000,
    specialRequests: "Early morning tea at 6:30 AM",
  },
  {
    bookingCode: "B104",
    guestEmail: "dev.malhotra@nexushotel.in",
    roomNumber: "R402",
    inOffset: 2,
    outOffset: 5,
    guestsCount: 3,
    status: BookingStatus.CONFIRMED,
    paymentStatus: PaymentStatus.PAID,
    totalAmount: 36000,
    specialRequests: "Airport sedan pickup & Jain breakfast",
  },
  {
    bookingCode: "B105",
    guestEmail: "meera.kapoor@nexushotel.in",
    roomNumber: "R305",
    inOffset: 1,
    outOffset: 4,
    guestsCount: 2,
    status: BookingStatus.CONFIRMED,
    paymentStatus: PaymentStatus.PENDING,
    totalAmount: 17400,
    specialRequests: "Extra memory-foam pillows",
  },
  {
    bookingCode: "B106",
    guestEmail: "arjun.reddy@nexushotel.in",
    roomNumber: "R404",
    inOffset: 3,
    outOffset: 5,
    guestsCount: 2,
    status: BookingStatus.CONFIRMED,
    paymentStatus: PaymentStatus.PENDING,
    totalAmount: 12400,
    specialRequests: "Airport drop on checkout day",
  },
  {
    bookingCode: "B107",
    guestEmail: "siddharth.rao@nexushotel.in",
    roomNumber: "R301",
    inOffset: 4,
    outOffset: 7,
    guestsCount: 1,
    status: BookingStatus.CONFIRMED,
    paymentStatus: PaymentStatus.PAID,
    totalAmount: 10500,
    specialRequests: "High-speed ethernet cable in room",
  },
  {
    bookingCode: "B108",
    guestEmail: "pooja.bansal@nexushotel.in",
    roomNumber: "R304",
    inOffset: -4,
    outOffset: -1,
    guestsCount: 2,
    status: BookingStatus.CHECKED_OUT,
    paymentStatus: PaymentStatus.PAID,
    totalAmount: 16500,
    specialRequests: "Twin beds arranged",
  },
  {
    bookingCode: "B109",
    guestEmail: "karan.mehta@nexushotel.in",
    roomNumber: "R403",
    inOffset: -5,
    outOffset: -2,
    guestsCount: 2,
    status: BookingStatus.CHECKED_OUT,
    paymentStatus: PaymentStatus.PAID,
    totalAmount: 35400,
    specialRequests: "Express checkout invoice",
  },
  {
    bookingCode: "B110",
    guestEmail: "arjun.reddy@nexushotel.in",
    roomNumber: "R301",
    inOffset: -8,
    outOffset: -6,
    guestsCount: 1,
    status: BookingStatus.CHECKED_OUT,
    paymentStatus: PaymentStatus.PAID,
    totalAmount: 7000,
    specialRequests: null,
  },
  {
    bookingCode: "B111",
    guestEmail: "meera.kapoor@nexushotel.in",
    roomNumber: "R404",
    inOffset: 2,
    outOffset: 4,
    guestsCount: 2,
    status: BookingStatus.CANCELLED,
    paymentStatus: PaymentStatus.REFUNDED,
    totalAmount: 12400,
    specialRequests: "Cancelled due to flight reschedule",
  },
  {
    bookingCode: "B112",
    guestEmail: "pooja.bansal@nexushotel.in",
    roomNumber: "R306",
    inOffset: -1,
    outOffset: 1,
    guestsCount: 2,
    status: BookingStatus.CANCELLED,
    paymentStatus: PaymentStatus.REFUNDED,
    totalAmount: 7200,
    specialRequests: "Room moved to maintenance; full refund issued",
  },
];

const DEMO_OPS: Array<{
  roomNumber: string;
  bookingCode: string | null;
  staffEmail: string | null;
  department: Department;
  dayOffset: number;
  yesterdayUpdate: string | null;
  todayTask: string;
  status: TaskStatus;
  priority: TaskPriority;
  issueBlocker: string | null;
  nextAction: string | null;
}> = [
  {
    roomNumber: "R304",
    bookingCode: "B108",
    staffEmail: "sunita.hk@nexushotel.in",
    department: Department.HOUSEKEEPING,
    dayOffset: 0,
    yesterdayUpdate: "Guest checked out late evening",
    todayTask: "Deep clean deluxe room R304 after checkout",
    status: TaskStatus.IN_PROGRESS,
    priority: TaskPriority.HIGH,
    issueBlocker: null,
    nextAction: "Mark AVAILABLE after supervisor check",
  },
  {
    roomNumber: "R403",
    bookingCode: "B109",
    staffEmail: "rakesh.hk@nexushotel.in",
    department: Department.HOUSEKEEPING,
    dayOffset: 0,
    yesterdayUpdate: "Linen stripped and sent to laundry",
    todayTask: "Full suite sanitization & minibar restock for R403",
    status: TaskStatus.PENDING,
    priority: TaskPriority.HIGH,
    issueBlocker: "Waiting on fresh bathrobes from laundry",
    nextAction: "Complete setup before 2 PM check-in window",
  },
  {
    roomNumber: "R306",
    bookingCode: "B112",
    staffEmail: "vikram.maint@nexushotel.in",
    department: Department.MAINTENANCE,
    dayOffset: 0,
    yesterdayUpdate: "Detected water seepage near washbasin pipe",
    todayTask: "Replace bathroom angle valve & pressure test R306",
    status: TaskStatus.IN_PROGRESS,
    priority: TaskPriority.HIGH,
    issueBlocker: "Sealant curing requires 4 hours",
    nextAction: "Re-open room for housekeeping inspection",
  },
  {
    roomNumber: "R401",
    bookingCode: "B101",
    staffEmail: "priya.desk@nexushotel.in",
    department: Department.FRONT_DESK,
    dayOffset: 0,
    yesterdayUpdate: "VIP guest checked in smoothly",
    todayTask: "Confirm late 3 PM checkout & fruit basket delivery for R401",
    status: TaskStatus.COMPLETED,
    priority: TaskPriority.MEDIUM,
    issueBlocker: null,
    nextAction: "Prepare folio summary by morning",
  },
  {
    roomNumber: "R402",
    bookingCode: "B104",
    staffEmail: "amit.desk@nexushotel.in",
    department: Department.FRONT_DESK,
    dayOffset: 0,
    yesterdayUpdate: "Booking B104 payment verified",
    todayTask: "Coordinate airport sedan pickup schedule with concierge",
    status: TaskStatus.PENDING,
    priority: TaskPriority.MEDIUM,
    issueBlocker: null,
    nextAction: "Share driver details via SMS 3 hours prior",
  },
  {
    roomNumber: "R302",
    bookingCode: "B103",
    staffEmail: "sunita.hk@nexushotel.in",
    department: Department.HOUSEKEEPING,
    dayOffset: 0,
    yesterdayUpdate: "Standard room prepared",
    todayTask: "Morning room refresh & tea tray refill for R302",
    status: TaskStatus.COMPLETED,
    priority: TaskPriority.LOW,
    issueBlocker: null,
    nextAction: "Collect payment balance at desk",
  },
  {
    roomNumber: "R303",
    bookingCode: "B102",
    staffEmail: "rakesh.hk@nexushotel.in",
    department: Department.HOUSEKEEPING,
    dayOffset: 0,
    yesterdayUpdate: "Guest requested extra towels",
    todayTask: "Deliver extra towel set & evening turndown service R303",
    status: TaskStatus.COMPLETED,
    priority: TaskPriority.MEDIUM,
    issueBlocker: null,
    nextAction: "Schedule checkout inspection tomorrow",
  },
  {
    roomNumber: "R305",
    bookingCode: "B105",
    staffEmail: "sunita.hk@nexushotel.in",
    department: Department.HOUSEKEEPING,
    dayOffset: 1,
    yesterdayUpdate: null,
    todayTask: "Stage memory-foam pillows & herbal tea kit in R305",
    status: TaskStatus.NOT_SCHEDULED,
    priority: TaskPriority.LOW,
    issueBlocker: null,
    nextAction: "Assign shift team tomorrow morning",
  },
  {
    roomNumber: "R301",
    bookingCode: "B107",
    staffEmail: "vikram.maint@nexushotel.in",
    department: Department.MAINTENANCE,
    dayOffset: 0,
    yesterdayUpdate: "Checked Wi-Fi signal strength",
    todayTask: "Test LAN port & provide ethernet patch cable in R301",
    status: TaskStatus.PENDING,
    priority: TaskPriority.LOW,
    issueBlocker: null,
    nextAction: "Confirm link speed >= 100 Mbps",
  },
  {
    roomNumber: "R404",
    bookingCode: "B106",
    staffEmail: "rohit.manager@nexushotel.in",
    department: Department.MANAGEMENT,
    dayOffset: 0,
    yesterdayUpdate: "Reviewed refund request on B111",
    todayTask: "Approve cancelled booking B111 refund audit & inspect R404 readiness",
    status: TaskStatus.COMPLETED,
    priority: TaskPriority.HIGH,
    issueBlocker: null,
    nextAction: "Archive audit note",
  },
];

async function main() {
  const passwordHash = hashPassword(DEFAULT_DEMO_PASSWORD);
  const statusOnly = process.argv.includes("--status");

  if (!statusOnly) {
    // 1. Seed Users (preserve existing records if already present)
    let createdUsers = 0;
    for (const u of DEMO_USERS) {
      const existing = await prisma.user.findUnique({ where: { email: u.email }, select: { id: true } });
      if (!existing) {
        await prisma.user.create({
          data: {
            ...u,
            passwordHash,
          },
        });
        createdUsers++;
      }
    }

    // 2. Seed Rooms
    let createdRooms = 0;
    for (const r of DEMO_ROOMS) {
      const existing = await prisma.room.findUnique({ where: { roomNumber: r.roomNumber }, select: { id: true } });
      if (!existing) {
        await prisma.room.create({ data: r });
        createdRooms++;
      }
    }

    // Load lookup maps
    const [allUsers, allRooms] = await Promise.all([
      prisma.user.findMany({ select: { id: true, email: true } }),
      prisma.room.findMany({ select: { id: true, roomNumber: true } }),
    ]);
    const userByEmail = new Map(allUsers.map((u) => [u.email, u.id]));
    const roomByNumber = new Map(allRooms.map((r) => [r.roomNumber, r.id]));

    // 3. Seed Bookings
    let createdBookings = 0;
    for (const b of DEMO_BOOKINGS) {
      const existing = await prisma.booking.findUnique({ where: { bookingCode: b.bookingCode }, select: { id: true } });
      if (existing) continue;
      const guestId = userByEmail.get(b.guestEmail);
      const roomId = roomByNumber.get(b.roomNumber);
      if (!guestId || !roomId) continue;

      await prisma.booking.create({
        data: {
          bookingCode: b.bookingCode,
          guestId,
          roomId,
          checkInDate: dateFromToday(b.inOffset),
          checkOutDate: dateFromToday(b.outOffset),
          guestsCount: b.guestsCount,
          status: b.status,
          paymentStatus: b.paymentStatus,
          totalAmount: b.totalAmount,
          specialRequests: b.specialRequests,
        },
      });
      createdBookings++;
    }

    const allBookings = await prisma.booking.findMany({ select: { id: true, bookingCode: true } });
    const bookingByCode = new Map(allBookings.map((b) => [b.bookingCode, b.id]));

    // 4. Seed Operations
    let createdOps = 0;
    for (const op of DEMO_OPS) {
      const roomId = roomByNumber.get(op.roomNumber);
      if (!roomId) continue;
      const existing = await prisma.operationTask.findFirst({
        where: { roomId, todayTask: op.todayTask },
        select: { id: true },
      });
      if (existing) continue;

      await prisma.operationTask.create({
        data: {
          roomId,
          bookingId: op.bookingCode ? bookingByCode.get(op.bookingCode) ?? null : null,
          assignedStaffId: op.staffEmail ? userByEmail.get(op.staffEmail) ?? null : null,
          department: op.department,
          date: dateFromToday(op.dayOffset),
          yesterdayUpdate: op.yesterdayUpdate,
          todayTask: op.todayTask,
          status: op.status,
          priority: op.priority,
          issueBlocker: op.issueBlocker,
          nextAction: op.nextAction,
        },
      });
      createdOps++;
    }

    console.log(
      `SEED_DONE: +${createdUsers} users, +${createdRooms} rooms, +${createdBookings} bookings, +${createdOps} operations (demo login password: ${DEFAULT_DEMO_PASSWORD})`
    );
  }

  // Always print updated totals & breakdowns
  const [users, rooms, bookings, ops] = await Promise.all([
    prisma.user.groupBy({ by: ["role"], _count: { _all: true } }),
    prisma.room.groupBy({ by: ["status"], _count: { _all: true } }),
    prisma.booking.groupBy({ by: ["status", "paymentStatus"], _count: { _all: true }, _sum: { totalAmount: true } }),
    prisma.operationTask.groupBy({ by: ["status"], _count: { _all: true } }),
  ]);

  const totalUsers = users.reduce((s, r) => s + r._count._all, 0);
  const totalRooms = rooms.reduce((s, r) => s + r._count._all, 0);
  const totalBookings = bookings.reduce((s, r) => s + r._count._all, 0);
  const totalOps = ops.reduce((s, r) => s + r._count._all, 0);

  console.log(
    JSON.stringify(
      {
        totals: { users: totalUsers, rooms: totalRooms, bookings: totalBookings, operations: totalOps },
        usersByRole: users,
        roomsByStatus: rooms,
        bookingsByStatusAndPayment: bookings.map((b) => ({
          status: b.status,
          paymentStatus: b.paymentStatus,
          count: b._count._all,
          amount: Number(b._sum.totalAmount || 0),
        })),
        operationsByStatus: ops,
      },
      null,
      2
    )
  );
}

main()
  .catch((err) => {
    console.error("SEED_DEMO_DATA_FAILED:", err?.message || err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
