import { Body, Controller, Delete, Get, Header, HttpCode, Inject, Param, ParseUUIDPipe, Post, Put, Query, StreamableFile, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import { IsIn, IsOptional, IsUUID } from 'class-validator';
import { ENVIRONMENT } from '../../config/environment.js';
import type { Environment } from '../../config/environment.js';
import { AuthGuard, CurrentUser } from '../auth/auth.guard.js';
import type { SignedInUser } from '../auth/session.service.js';
import { CashierService } from './cashier.service.js';
import { AddExpenseInput, AdvanceInput, CashCloseInput, ClosingInput, DayInput, OpeningInput, RangeInput,
  SettlementInput, SettlementPreviewInput } from './finance.inputs.js';
import { PayrollService } from './payroll.service.js';
import { renderTransactionPdf } from './report-pdf.js';
import type { ReportLanguage } from './report-pdf.js';

const uuid = new ParseUUIDPipe({ version:'4' });

class ReportInput extends RangeInput {
  @ApiPropertyOptional({ format:'uuid' }) @IsOptional() @IsUUID('4')
  branchId?: string;
}

class PdfReportInput extends ReportInput {
  @ApiPropertyOptional({ enum:['en','si','ta'] }) @IsOptional() @IsIn(['en','si','ta'])
  language?: ReportLanguage;
}

@ApiTags('Cashier and expenses')
@ApiBearerAuth()
@UseGuards(AuthGuard)
@Controller('salon/branches/:branchId/finance')
export class CashierController {
  constructor(private readonly cash:CashierService) {}

  @Get('cashier')
  summary(@CurrentUser() user:SignedInUser,@Param('branchId',uuid) branchId:string,@Query() input:DayInput) {
    return this.cash.summary(user.userId,branchId,input.date);
  }

  @Get('summary')
  period(@CurrentUser() user:SignedInUser,@Param('branchId',uuid) branchId:string,@Query() input:RangeInput) {
    return this.cash.period(user.userId,branchId,input);
  }

  @Get('expenses')
  expenses(@CurrentUser() user:SignedInUser,@Param('branchId',uuid) branchId:string,@Query() input:DayInput) {
    return this.cash.expenses(user.userId,branchId,input.date);
  }

  @Post('expenses')
  addExpense(@CurrentUser() user:SignedInUser,@Param('branchId',uuid) branchId:string,@Body() input:AddExpenseInput) {
    return this.cash.addExpense(user.userId,branchId,input);
  }

  @Delete('expenses/:expenseId')
  @HttpCode(204)
  voidExpense(@CurrentUser() user:SignedInUser,@Param('branchId',uuid) branchId:string,@Param('expenseId',uuid) expenseId:string) {
    return this.cash.voidExpense(user.userId,branchId,expenseId);
  }

  @Put('opening')
  opening(@CurrentUser() user:SignedInUser,@Param('branchId',uuid) branchId:string,@Body() input:OpeningInput) {
    return this.cash.opening(user.userId,branchId,input);
  }

  @Put('closing-adjustment')
  adjustment(@CurrentUser() user:SignedInUser,@Param('branchId',uuid) branchId:string,@Body() input:ClosingInput) {
    return this.cash.adjust(user.userId,branchId,input);
  }

  @Post('close')
  @HttpCode(200)
  close(@CurrentUser() user:SignedInUser,@Param('branchId',uuid) branchId:string,@Body() input:CashCloseInput) {
    return this.cash.close(user.userId,branchId,input);
  }

  @Post('reopen')
  @HttpCode(200)
  reopen(@CurrentUser() user:SignedInUser,@Param('branchId',uuid) branchId:string,@Body() input:DayInput) {
    return this.cash.reopen(user.userId,branchId,input.date);
  }

  @Post('clear-expired-bookings')
  @HttpCode(200)
  clearExpired(@CurrentUser() user:SignedInUser,@Param('branchId',uuid) branchId:string,@Body() input:DayInput) {
    return this.cash.clearExpired(user.userId,branchId,input.date);
  }
}

@ApiTags('Staff salary')
@ApiBearerAuth()
@UseGuards(AuthGuard)
@Controller('salon')
export class PayrollController {
  constructor(private readonly payroll:PayrollService) {}

  @Get('staff/:staffId/work-history')
  history(@CurrentUser() user:SignedInUser,@Param('staffId',uuid) staffId:string,@Query() input:ReportInput) {
    return this.payroll.history(user.userId,staffId,input,input.branchId);
  }

  @Post('branches/:branchId/staff/:staffId/attendance')
  @HttpCode(200)
  attend(@CurrentUser() user:SignedInUser,@Param('branchId',uuid) branchId:string,@Param('staffId',uuid) staffId:string) {
    return this.payroll.attend(user.userId,branchId,staffId);
  }

  @Post('branches/:branchId/staff/:staffId/advances')
  advance(@CurrentUser() user:SignedInUser,@Param('branchId',uuid) branchId:string,@Param('staffId',uuid) staffId:string,@Body() input:AdvanceInput) {
    return this.payroll.advance(user.userId,branchId,staffId,input);
  }

  @Post('branches/:branchId/staff/:staffId/settlements')
  settle(@CurrentUser() user:SignedInUser,@Param('branchId',uuid) branchId:string,@Param('staffId',uuid) staffId:string,@Body() input:SettlementInput) {
    return this.payroll.settle(user.userId,branchId,staffId,input);
  }

  @Post('branches/:branchId/staff/:staffId/settlements/preview')
  @HttpCode(200)
  previewSettlement(@CurrentUser() user:SignedInUser,@Param('branchId',uuid) branchId:string,
    @Param('staffId',uuid) staffId:string,@Body() input:SettlementPreviewInput) {
    return this.payroll.previewSettlement(user.userId,branchId,staffId,input.dates);
  }

  @Delete('branches/:branchId/payouts/:paymentId')
  @HttpCode(204)
  void(@CurrentUser() user:SignedInUser,@Param('branchId',uuid) branchId:string,@Param('paymentId',uuid) paymentId:string) {
    return this.payroll.void(user.userId,branchId,paymentId);
  }
}

function spreadsheetCell(value: unknown) {
  const raw = value === null || value === undefined ? '' : value instanceof Date ? value.toISOString() : String(value);
  const text = typeof value === 'string' && /^[=+\-@\t\r]/.test(raw.trimStart()) ? "'" + raw : raw;
  return '"' + text.replaceAll('"','""') + '"';
}

@ApiTags('Owner reports')
@ApiBearerAuth()
@UseGuards(AuthGuard)
@Controller('owner/reports')
export class OwnerReportsController {
  constructor(private readonly cash:CashierService,@Inject(ENVIRONMENT) private readonly env:Environment) {}

  @Get()
  reports(@CurrentUser() user:SignedInUser,@Query() input:ReportInput) {
    return this.cash.reports(user.userId,input,input.branchId);
  }

  @Get('transactions.pdf')
  @Header('Content-Disposition', 'attachment; filename="transactions.pdf"')
  async pdf(@CurrentUser() user:SignedInUser,@Query() input:PdfReportInput) {
    const { transactions } = await this.cash.reports(user.userId,input,input.branchId);
    return new StreamableFile(await renderTransactionPdf(this.env.appName,input.from,input.to,transactions,input.language ?? 'en'),
      { type:'application/pdf' });
  }

  @Get('transactions.csv')
  @Header('Content-Disposition', 'attachment; filename="transactions.csv"')
  async csv(@CurrentUser() user:SignedInUser,@Query() input:ReportInput) {
    const { transactions } = await this.cash.reports(user.userId,input,input.branchId);
    const columns = ['date','branchId','barberName','customerName','amountLkr','tipLkr','method','completedBy','completedAt','adjustmentReason'] as const;
    const content = [columns.join(','), ...transactions.map((record) => columns.map((column) => spreadsheetCell(record[column])).join(','))].join('\r\n');
    return new StreamableFile(Buffer.from('\ufeff'+content), { type:'text/csv; charset=utf-8' });
  }
}
