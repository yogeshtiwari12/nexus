import { z } from "zod";
import { prisma } from "../db";
import { AuthContext, checkPermission } from "../auth";
import { Department, Role, TaskStatus } from "@prisma/client";
import { buildToolResult, cleanOptionalString, isNewRecord } from "./response";

export const listStaffSchema = z.object({
  department: z
    .enum(["FRONT_DESK", "HOUSEKEEPING", "MAINTENANCE", "MANAGEMENT"])
    .nullish()
    .describe("Department filter"),
  search: z.string().nullish().describe("Search name or email"),
});

export type ListStaffInput = z.infer<typeof listStaffSchema>;

export async function handleListStaff(input: ListStaffInput, auth: AuthContext) {
  try {
    // STRICTLY RESTRICTED TO SUPER_ADMIN ONLY
    const perm = checkPermission(auth, [Role.SUPER_ADMIN]);
    if (!perm.allowed) {
      return buildToolResult(
        {
          success: false,
          errorCode: "FORBIDDEN",
          message:
            "Permission denied: /staff directory is strictly restricted to SUPER_ADMIN.",
        },
        true
      );
    }

    const where: Record<string, unknown> = {
      role: { in: [Role.SUPER_ADMIN, Role.ADMIN, Role.STAFF] },
    };

    if (input.department) {
      where.department = input.department as Department;
    }

    const q = cleanOptionalString(input.search);
    if (q) {
      where.OR = [
        { name: { contains: q, mode: "insensitive" } },
        { email: { contains: q, mode: "insensitive" } },
        { phone: { contains: q, mode: "insensitive" } },
      ];
    }

    const staffMembers = await prisma.user.findMany({
      where,
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        department: true,
        phone: true,
        address: true,
        city: true,
        country: true,
        emergencyContact: true,
        createdAt: true,
        updatedAt: true,
        assignedOperations: {
          orderBy: [{ date: "desc" }, { createdAt: "desc" }],
          select: {
            id: true,
            date: true,
            todayTask: true,
            priority: true,
            status: true,
            room: { select: { roomNumber: true } },
          },
          take: 10,
        },
      },
      orderBy: [{ role: "asc" }, { name: "asc" }],
      take: 100,
    });

    const formatted = staffMembers.map((u) => {
      const pendingTasks = u.assignedOperations.filter((t) => t.status === TaskStatus.PENDING).length;
      const inProgressTasks = u.assignedOperations.filter((t) => t.status === TaskStatus.IN_PROGRESS).length;
      const completedTasks = u.assignedOperations.filter((t) => t.status === TaskStatus.COMPLETED).length;

      return {
        id: u.id,
        name: u.name,
        email: u.email,
        role: u.role,
        department: u.department || null,
        phone: u.phone || null,
        address: u.address || null,
        city: u.city || null,
        country: u.country || null,
        emergencyContact: u.emergencyContact || null,
        taskLoad: {
          totalAssigned: u.assignedOperations.length,
          pending: pendingTasks,
          inProgress: inProgressTasks,
          completed: completedTasks,
        },
        recentTasks: u.assignedOperations.slice(0, 3).map((t) => ({
          id: t.id,
          date: t.date.toISOString().split("T")[0],
          roomNumber: t.room.roomNumber,
          todayTask: t.todayTask,
          priority: t.priority,
          status: t.status,
        })),
        createdAt: u.createdAt.toISOString().split("T")[0],
        isNew: isNewRecord(u.createdAt, 5),
        updatedAt: u.updatedAt.toISOString().split("T")[0],
      };
    });

    return buildToolResult({
      success: true,
      totalStaff: formatted.length,
      staff: formatted,
    });
  } catch (error: any) {
    return buildToolResult(
      {
        success: false,
        errorCode: "LIST_STAFF_FAILED",
        message: error.message || "Failed to load staff roster",
      },
      true
    );
  }
}
