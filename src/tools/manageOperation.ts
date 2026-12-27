import { z } from "zod";
import { prisma } from "../db";
import { AuthContext, checkPermission } from "../auth";
import { Department, Role, RoomStatus, TaskPriority, TaskStatus } from "@prisma/client";
import { buildToolResult, cleanOptionalString, isNewRecord, isValidEmail, isValidIsoDate } from "./response";

export const manageOperationSchema = z.object({
  action: z
    .enum(["LIST_DAILY", "ALL", "ASSIGN_TASK", "UPDATE_TASK", "DELETE_TASK"])
    .describe("LIST_DAILY, ALL, ASSIGN_TASK, UPDATE_TASK, or DELETE_TASK"),
  date: z.string().nullish().describe("Date YYYY-MM-DD"),
  taskId: z.string().nullish().describe("OperationTask UUID"),
  roomNumber: z.string().nullish().describe("Room number e.g. 104"),
  staffEmail: z.string().nullish().describe("Assigned staff email"),
  department: z
    .enum(["HOUSEKEEPING", "MAINTENANCE", "FRONT_DESK", "MANAGEMENT"])
    .nullish()
    .describe("Department"),
  todayTask: z.string().nullish().describe("Task description"),
  yesterdayUpdate: z.string().nullish().describe("Previous log"),
  status: z.enum(["NOT_SCHEDULED", "PENDING", "IN_PROGRESS", "COMPLETED"]).nullish().describe("Status"),
  priority: z.enum(["LOW", "MEDIUM", "HIGH"]).nullish().describe("Priority"),
  issueBlocker: z.string().nullish().describe("Blocker note"),
  nextAction: z.string().nullish().describe("Next action"),
});

export type ManageOperationInput = z.infer<typeof manageOperationSchema>;

export async function handleManageOperation(input: ManageOperationInput, auth: AuthContext) {
  try {
    const perm = checkPermission(
      auth,
      input.action === "DELETE_TASK"
        ? [Role.ADMIN, Role.SUPER_ADMIN]
        : [Role.ADMIN, Role.SUPER_ADMIN, Role.STAFF]
    );
    if (!perm.allowed) {
      return buildToolResult(
        {
          success: false,
          errorCode: "FORBIDDEN",
          message: perm.reason,
        },
        true
      );
    }

    const cleanDate = cleanOptionalString(input.date);
    if (cleanDate && !isValidIsoDate(cleanDate)) {
      return buildToolResult(
        { success: false, errorCode: "VALIDATION_ERROR", message: "date must be YYYY-MM-DD." },
        true
      );
    }
    const todayDate = cleanDate ? new Date(cleanDate) : new Date();
    const normalizedDate = new Date(todayDate.toISOString().split("T")[0]);

    const formatOperationTask = (t: any) => ({
      id: t.id,
      date: t.date.toISOString().split("T")[0],
      roomNumber: t.room.roomNumber,
      roomType: t.room.type,
      department: t.department,
      assignedStaff: t.assignedStaff?.name || null,
      assignedStaffEmail: t.assignedStaff?.email || null,
      bookingCode: t.booking?.bookingCode || null,
      currentGuest: t.booking?.guest?.name || null,
      yesterdayUpdate: t.yesterdayUpdate || null,
      todayTask: t.todayTask,
      status: t.status,
      priority: t.priority,
      issue: t.issueBlocker || null,
      nextAction: t.nextAction || null,
      createdAt: t.createdAt.toISOString(),
      isNew: isNewRecord(t.createdAt, 5),
      updatedAt: t.updatedAt.toISOString(),
    });

    if (input.action === "LIST_DAILY" || input.action === "ALL") {
      const isAll = input.action === "ALL";
      const tasks = await prisma.operationTask.findMany({
        where: isAll ? {} : { date: normalizedDate },
        select: {
          id: true,
          date: true,
          department: true,
          yesterdayUpdate: true,
          todayTask: true,
          status: true,
          priority: true,
          issueBlocker: true,
          nextAction: true,
          createdAt: true,
          updatedAt: true,
          room: { select: { roomNumber: true, type: true } },
          assignedStaff: { select: { name: true, email: true } },
          booking: {
            select: {
              bookingCode: true,
              guest: { select: { name: true } },
            },
          },
        },
        orderBy: isAll
          ? [{ date: "desc" }, { createdAt: "desc" }]
          : [{ priority: "desc" }, { createdAt: "desc" }],
        take: 100,
      });

      const formatted = tasks.map(formatOperationTask);
      const statusSummary = {
        PENDING: formatted.filter((t) => t.status === TaskStatus.PENDING).length,
        IN_PROGRESS: formatted.filter((t) => t.status === TaskStatus.IN_PROGRESS).length,
        COMPLETED: formatted.filter((t) => t.status === TaskStatus.COMPLETED).length,
        NOT_SCHEDULED: formatted.filter((t) => t.status === TaskStatus.NOT_SCHEDULED).length,
      };

      return buildToolResult({
        success: true,
        scope: isAll ? "ALL_HISTORY" : "DAILY",
        ...(isAll ? {} : { date: normalizedDate.toISOString().split("T")[0] }),
        totalOperations: formatted.length,
        statusSummary,
        operations: formatted,
      });
    }

    if (input.action === "ASSIGN_TASK") {
      if (!input.roomNumber || !input.todayTask) {
        return buildToolResult(
          {
            success: false,
            errorCode: "VALIDATION_ERROR",
            message: "roomNumber and todayTask are required for ASSIGN_TASK.",
          },
          true
        );
      }

      const room = await prisma.room.findUnique({
        where: { roomNumber: input.roomNumber },
      });

      if (!room) {
        return buildToolResult(
          {
            success: false,
            errorCode: "ROOM_NOT_FOUND",
            message: `Room '${input.roomNumber}' not found.`,
          },
          true
        );
      }

      let staffId: string | undefined;
      const cleanStaffEmail = cleanOptionalString(input.staffEmail);
      if (cleanStaffEmail) {
        if (!isValidEmail(cleanStaffEmail)) {
          return buildToolResult(
            { success: false, errorCode: "VALIDATION_ERROR", message: "staffEmail must be a valid email." },
            true
          );
        }
        const staff = await prisma.user.findUnique({
          where: { email: cleanStaffEmail.toLowerCase() },
        });
        if (!staff) {
          return buildToolResult(
            {
              success: false,
              errorCode: "STAFF_NOT_FOUND",
              message: `Staff member with email '${input.staffEmail}' does not exist.`,
            },
            true
          );
        }
        staffId = staff.id;
      }

      const activeBooking = await prisma.booking.findFirst({
        where: {
          roomId: room.id,
          status: { in: ["CONFIRMED", "CHECKED_IN"] },
        },
      });

      const task = await prisma.operationTask.create({
        data: {
          date: normalizedDate,
          roomId: room.id,
          bookingId: activeBooking?.id,
          assignedStaffId: staffId,
          department: input.department ? (input.department as Department) : Department.HOUSEKEEPING,
          yesterdayUpdate: input.yesterdayUpdate,
          todayTask: input.todayTask,
          status: input.status ? (input.status as TaskStatus) : TaskStatus.PENDING,
          priority: input.priority ? (input.priority as TaskPriority) : TaskPriority.MEDIUM,
          issueBlocker: input.issueBlocker,
          nextAction: input.nextAction,
        },
        include: { room: true, assignedStaff: true },
      });

      return buildToolResult({
        success: true,
        message: `Task successfully assigned for Room ${input.roomNumber}.`,
        task: {
          id: task.id,
          roomNumber: task.room.roomNumber,
          task: task.todayTask,
          assignedTo: task.assignedStaff?.name || null,
          department: task.department,
          status: task.status,
          priority: task.priority,
        },
      });
    }

    if (input.action === "UPDATE_TASK") {
      if (!input.taskId) {
        return buildToolResult(
          {
            success: false,
            errorCode: "VALIDATION_ERROR",
            message: "taskId is required for UPDATE_TASK.",
          },
          true
        );
      }

      const existingTask = await prisma.operationTask.findUnique({
        where: { id: input.taskId },
      });

      if (!existingTask) {
        return buildToolResult(
          {
            success: false,
            errorCode: "TASK_NOT_FOUND",
            message: `Operation task '${input.taskId}' does not exist.`,
          },
          true
        );
      }

      const updateData: Record<string, unknown> = {};
      if (input.status) updateData.status = input.status as TaskStatus;
      if (input.todayTask) updateData.todayTask = input.todayTask;
      if (input.yesterdayUpdate) updateData.yesterdayUpdate = input.yesterdayUpdate;
      if (input.issueBlocker) updateData.issueBlocker = input.issueBlocker;
      if (input.nextAction) updateData.nextAction = input.nextAction;
      if (input.department) updateData.department = input.department as Department;
      if (input.priority) updateData.priority = input.priority as TaskPriority;

      if (input.staffEmail) {
        const staff = await prisma.user.findUnique({ where: { email: input.staffEmail } });
        if (!staff) {
          return buildToolResult(
            {
              success: false,
              errorCode: "STAFF_NOT_FOUND",
              message: `Staff member with email '${input.staffEmail}' does not exist.`,
            },
            true
          );
        }
        updateData.assignedStaffId = staff.id;
      }

      const updated = await prisma.$transaction(async (tx) => {
        const nextTask = await tx.operationTask.update({
          where: { id: input.taskId! },
          data: updateData,
          include: { room: true, assignedStaff: true },
        });

        if (input.status === "COMPLETED" && nextTask.department === Department.HOUSEKEEPING) {
          const activeStay = await tx.booking.findFirst({
            where: {
              roomId: nextTask.roomId,
              status: "CHECKED_IN",
            },
          });

          if (!activeStay) {
            const updatedRoom = await tx.room.update({
              where: { id: nextTask.roomId },
              data: { status: RoomStatus.AVAILABLE },
            });
            nextTask.room.status = updatedRoom.status;
          }
        }

        return nextTask;
      });

      return buildToolResult({
        success: true,
        message: `Operation task updated to '${updated.status}'.`,
        task: {
          id: updated.id,
          roomNumber: updated.room.roomNumber,
          task: updated.todayTask,
          assignedTo: updated.assignedStaff?.name || null,
          status: updated.status,
          priority: updated.priority,
          roomStatusNow: updated.room.status,
        },
      });
    }

    if (input.action === "DELETE_TASK") {
      if (!input.taskId) {
        return buildToolResult(
          {
            success: false,
            errorCode: "VALIDATION_ERROR",
            message: "taskId is required for DELETE_TASK.",
          },
          true
        );
      }

      const existingTask = await prisma.operationTask.findUnique({
        where: { id: input.taskId },
        include: { room: true },
      });

      if (!existingTask) {
        return buildToolResult(
          {
            success: false,
            errorCode: "TASK_NOT_FOUND",
            message: `Operation task '${input.taskId}' does not exist.`,
          },
          true
        );
      }

      await prisma.operationTask.delete({ where: { id: input.taskId } });

      return buildToolResult({
        success: true,
        message: `Deleted operation task '${existingTask.todayTask}' for Room ${existingTask.room.roomNumber}.`,
        deletedTaskId: input.taskId,
      });
    }

    return buildToolResult(
      {
        success: false,
        errorCode: "VALIDATION_ERROR",
        message: `Unsupported action '${input.action}'`,
      },
      true
    );
  } catch (error: any) {
    return buildToolResult(
      {
        success: false,
        errorCode: "OPERATION_FAILED",
        message: error.message || "Failed to manage operation",
      },
      true
    );
  }
}
