# Hotel Management MCP Server & Live Dashboard 🏨

> **Hackathon #01: Build Your First MCP Server**  
> Theme: AI × Real-World Software | Standard: Model Context Protocol (MCP)

---

## 1. Problem Statement
Hotels operate on dynamic operational systems handling room statuses, guest reservations, payments, and multi-department daily maintenance tasks (Housekeeping, Front Desk, Engineering). Currently, managers and staff must manually look through disjointed spreadsheets and software screens to assess daily check-ins, unblock room repairs, or schedule cleanings. 

Traditional AI chatbots cannot access or update this live data. **Hotel Management MCP** solves this by providing a standardized, secure Model Context Protocol interface that allows AI agents to directly query live hotel occupancy, manage guest bookings, process settlements, and assign/update daily operational tasks using natural language.

---

## 2. Architecture & MCP Protocol Compliance

```text
┌────────────────────────────────────────────────────────┐
│               AI Client / MCP Inspector                │
└───────────────────────────┬────────────────────────────┘
                            │ JSON-RPC 2.0 over stdio OR HTTP API
                            ▼
┌────────────────────────────────────────────────────────┐
│             Hotel Management MCP Server                │
│                 (TypeScript / Node)                    │
├────────────────────────────────────────────────────────┤
│  • Zero-Trust Role-Based Access Control                │
│    (SUPER_ADMIN, ADMIN, STAFF, GUEST)                  │
│  • Input Validation & Normalization (Zod Schemas)      │
│  • Safe Structured JSON Output (with error typing)     │
├────────────────────────────────────────────────────────┤
│  8 MCP Tools Exposed:                                  │
│   1. list_bookings         - Filter check-ins / stays  │
│   2. get_booking           - Full booking & stay specs │
│   3. manage_booking        - Create/Update/Cancel with │
│                              Double-Booking Prevention │
│   4. manage_operation      - Assign & update tasks     │
│   5. get_hotel_status      - Executive metrics/finance │
│   6. manage_user           - Modify user roles & depts │
│   7. manage_payment        - Settle/refund booking fee │
│   8. update_guest_details  - Special requests & profile│
├────────────────────────────────────────────────────────┤
│  MCP Prompts Exposed:                                  │
│   • daily_morning_briefing - Executive summary flow    │
│   • guest_checkout_inspection - Vacating room checklist│
├────────────────────────────────────────────────────────┤
│  MCP Resources Exposed:                                │
│   • hotel://rooms/status       - Live room occupancy   │
│   • hotel://analytics/summary  - Real-time KPIs        │
│   • hotel://operations/today   - Daily department tasks│
└───────────────────────────┬────────────────────────────┘
                            │ Prisma ORM
                            ▼
┌────────────────────────────────────────────────────────┐
│              PostgreSQL Database (Local)               │
│   (Users, Rooms, Bookings, OperationTasks)             │
└────────────────────────────────────────────────────────┘
```

---

## 3. Tools Documentation

### Tool 1: `list_bookings`
* **Purpose:** Retrieve active, upcoming, or past bookings with optional date and status filters.
* **Input Parameters:**
  * `date` (string, optional): Format `YYYY-MM-DD`.
  * `status` (enum, optional): `CONFIRMED`, `CHECKED_IN`, `CHECKED_OUT`, `CANCELLED`.
  * `actorEmail` (string, optional): Simulates user identity for role-based data filtering.
* **Output:** List of matching bookings with guest name, room number, stay dates, amount, and payment status.

### Tool 2: `get_booking`
* **Purpose:** Fetch detailed breakdown of a specific guest stay (case-insensitive booking code support).
* **Input Parameters:**
  * `bookingCode` (string, required): e.g. `"B001"` or `"b001"`.
  * `actorEmail` (string, optional): For access restriction verification.
* **Output:** Guest profile, room features, financial breakdown, and linked operational tasks.
* **Error Handling:** Returns controlled `BOOKING_NOT_FOUND` if ID doesn't exist, or `FORBIDDEN` if a guest inspects another guest's booking.

### Tool 3: `manage_booking`
* **Purpose:** Create new reservations, change status (e.g. check-in/out), or cancel bookings.
* **Input Parameters:**
  * `action` (enum, required): `CREATE`, `UPDATE_STATUS`, `CANCEL`.
  * `bookingCode` (string, optional): Required for update/cancel.
  * `guestName`, `guestEmail`, `roomNumber`, `checkInDate`, `checkOutDate` (for creation).
  * `paymentStatus` (enum, optional): `PENDING`, `PAID`, `REFUNDED`.
* **RBAC:** Restricted to `ADMIN` and `SUPER_ADMIN`.
* **Side-effects & Safety:**
  * **Double-Booking Prevention:** Automatically checks existing confirmed or checked-in bookings for overlapping dates.
  * **Collision-Safe Codes:** Dynamically calculates sequential booking codes (`B001`, `B002`...).
  * **Room Status Synchronization:** Automatically updates `RoomStatus` (`CHECKED_IN` -> `OCCUPIED`, `CHECKED_OUT` -> `CLEANING`, `CANCEL` -> `AVAILABLE`).

### Tool 4: `manage_operation`
* **Purpose:** Coordinate daily hotel department tasks (Housekeeping, Maintenance, Front Desk) mapping directly to Yesterday's work + Today's task schedules.
* **Input Parameters:**
  * `action` (enum, required): `LIST_DAILY`, `ASSIGN_TASK`, `UPDATE_TASK`.
  * `roomNumber`, `todayTask`, `staffEmail`, `department`, `priority`.
  * `yesterdayUpdate`, `issueBlocker`, `nextAction`, `status`.
* **RBAC:** `ADMIN`, `SUPER_ADMIN`, and `STAFF`.
* **Side-effects:** Completing cleaning resets room to `AVAILABLE` only if no guest is currently checked in.

### Tool 5: `get_hotel_status`
* **Purpose:** Executive operational overview for hotel managers.
* **Output:** Total rooms, occupancy percentage, count of occupied/cleaning/maintenance rooms, today's expected check-ins & check-outs, pending staff tasks, and financial totals (collected vs pending).
* **RBAC:** Strictly restricted to `SUPER_ADMIN`.

### Tool 6: `manage_user`
* **Purpose:** Modify user profiles, assign roles (`ADMIN`, `STAFF`, `GUEST`), or change staff departments.
* **RBAC:** `SUPER_ADMIN` only for role/department modification; `ADMIN`/`STAFF` can list users.

### Tool 7: `manage_payment`
* **Purpose:** Record guest payment settlements, issue refunds, or inspect financial status for a booking.
* **Input Parameters:**
  * `action`: `GET_PAYMENT_INFO`, `RECORD_PAYMENT`, `UPDATE_PAYMENT_STATUS`, `REFUND`.
  * `bookingCode`: Unique code (e.g. `B001`).
  * `paidAmount`: Payment amount received (preserves original total booking cost).
  * `paymentMethod`, `transactionNote`.
* **RBAC:** `ADMIN` and `SUPER_ADMIN`.

### Tool 8: `update_guest_details`
* **Purpose:** Update guest contact details (phone, name), room guest count, or create high-priority staff service requests.
* **RBAC:** Guest self-service (can only update own booking) or Hotel Staff.

---

## 4. MCP Prompts & Resources

### Prompts
1. `daily_morning_briefing`: Pre-built executive flow that calls `get_hotel_status`, `list_bookings`, and `manage_operation` in sequence.
2. `guest_checkout_inspection`: Automatic housekeeping task generator upon room vacate.

### Resources
1. `hotel://rooms/status`: Real-time catalog of all rooms, floors, pricing, and occupancy status.
2. `hotel://analytics/summary`: Real-time occupancy rate and executive metrics.
3. `hotel://operations/today`: Live roster of all department tasks and maintenance blockers for the current date.

---

## 5. Setup & Running

### Prerequisites
- Node.js (v18+ or v20+)
- PostgreSQL database instance running locally or via Docker

### 1. Installation
```bash
npm install
```

### 2. Configure Environment
Create `.env`:
```env
DATABASE_URL="postgresql://postgres:postgres@localhost:5432/hotel_mcp?schema=public"
```

### 3. Setup Database & Seed Dummy Data
```bash
npx prisma db push
npm run db:seed
```

### 4. Run Live Interactive Dashboard & AI Console
```bash
npm run dev
```
Open [http://localhost:3000](http://localhost:3000) to view live hotel sheets and test MCP tool execution in real time!

### 5. Run Standalone MCP Server (Stdio)
```bash
npm run mcp
```
Or test via official GUI Inspector:
```bash
npm run inspector
```

### 6. Run Complete Verification Test Suite
```bash
npx tsx test_mcp.ts
```

---

## 6. Security Considerations & Mitigations

1. **Risk 1: Unauthorized Booking Modification / Cancellation**
   * *Mitigation:* Strict Zero-Trust Role-Based Access Control (RBAC). `manage_booking` requires `ADMIN` or `SUPER_ADMIN`. `GUEST` accounts can only read and modify their own bookings. Fallback identity is unprivileged `GUEST` by default.
2. **Risk 2: Sensitive Customer Data Leakage (PII Exfiltration)**
   * *Mitigation:* Response models sanitize output data, exposing only minimal fields necessary (`guest.name`, `guest.email`, booking status) and omit internal tokens/secrets.
3. **Risk 3: Accidental Double-Booking / Race Conditions**
   * *Mitigation:* Input validation with Zod enforces date formats, and the business logic strictly verifies chronological room availability against overlapping active bookings before committing records.
4. **Risk 4: Direct Unrestricted Database Tampering (SQL Injection)**
   * *Mitigation:* The AI is given pre-compiled, parameter-validated MCP tools through Prisma ORM—no raw SQL execution is ever exposed.

---

## 7. What I Learned

1. **MCP Decouples AI from Backend Architecture:** The AI model doesn't need to know PostgreSQL relational tables, foreign key constraints, or internal database schemas. It only interacts with clean, declarative MCP tool interfaces.
2. **Deterministic Validation is Non-Negotiable:** LLMs frequently produce fuzzy dates or lowercase codes (`b001` vs `B001`). Enforcing strict Zod validation, string normalization, and structured error responses keeps the system resilient.
3. **Security Must Reside at the Tool Layer:** You cannot rely on LLM system prompt instructions to enforce authorization. Permissions (RBAC) and data isolation must be hardcoded inside the MCP tool execution handlers before database mutations.
4. **Resources vs. Tools Distinction:** Using MCP Resources (`hotel://rooms/status`, `hotel://analytics/summary`) provides passive, real-time context without requiring the AI to consume tokens on repetitive function calls.

---

## 8. Bonus Challenges Achieved ⭐

* **⭐ Bonus 1 — Resources:** Exposing live real-time hotel state via standard MCP Resources (`hotel://rooms/status`, `hotel://analytics/summary`, `hotel://operations/today`).
* **⭐ Bonus 2 — Authentication & RBAC:** Role-Based Access Control (`SUPER_ADMIN`, `ADMIN`, `STAFF`, `GUEST`) enforcing zero-trust data isolation and preventing privilege escalation.

