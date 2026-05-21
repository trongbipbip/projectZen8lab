import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { AuthRequest, JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { UserRole } from '../users/user.entity';
import { AdminService } from './admin.service';

@Controller('admin')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.ADMIN)
export class AdminController {
  constructor(private readonly adminService: AdminService) {}

  @Get('dashboard')
  dashboard() {
    return this.adminService.dashboard();
  }

  @Get('bookings')
  bookings(@Query() query: Record<string, string | undefined>) {
    return this.adminService.findBookings(query);
  }

  @Get('bookings/:id')
  booking(@Param('id') id: string) {
    return this.adminService.findBooking(id);
  }

  @Patch('bookings/:id/cancel')
  cancelBooking(
    @Param('id') id: string,
    @Req() request: AuthRequest,
    @Body() body: { reason?: string },
  ) {
    return this.adminService.cancelBooking(id, request.user.id, body?.reason);
  }

  @Get('users')
  users(@Query() query: Record<string, string | undefined>) {
    return this.adminService.findUsers(query);
  }

  @Get('users/:id')
  user(@Param('id') id: string) {
    return this.adminService.findUser(id);
  }

  @Patch('users/:id/block')
  blockUser(@Param('id') id: string, @Req() request: AuthRequest) {
    return this.adminService.blockUser(id, request.user.id);
  }

  @Patch('users/:id/unblock')
  unblockUser(@Param('id') id: string) {
    return this.adminService.unblockUser(id);
  }

  @Patch('users/:id/role')
  updateRole(
    @Param('id') id: string,
    @Req() request: AuthRequest,
    @Body() body: { role?: UserRole },
  ) {
    return this.adminService.updateUserRole(id, request.user.id, body?.role);
  }

  @Get('payments')
  payments(@Query() query: Record<string, string | undefined>) {
    return this.adminService.findPayments(query);
  }

  @Get('reports')
  reports(@Query() query: Record<string, string | undefined>) {
    return this.adminService.reports(query);
  }

  @Get('health')
  health() {
    return this.adminService.health();
  }
}
