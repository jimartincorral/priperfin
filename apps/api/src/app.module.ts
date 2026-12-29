import { Module, NestModule, MiddlewareConsumer } from '@nestjs/common';
import { APP_GUARD, RouterModule } from '@nestjs/core';
import { ThrottlerModule, ThrottlerGuard } from '@nestjs/throttler';
import { IngressPathMiddleware } from './ingress-path.middleware';
import { IngressSecurityMiddleware } from './ingress-security.middleware';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { PrismaModule } from './prisma/prisma.module';
import { CategoriesModule } from './categories/categories.module';
import { TransactionsModule } from './transactions/transactions.module';
import { SavingsGoalsModule } from './savings-goals/savings-goals.module';
import { ReportsModule } from './reports/reports.module';
import { AdminModule } from './admin/admin.module';
import { SettingsModule } from './settings/settings.module';
import { MonthlyBalancesModule } from './monthly-balances/monthly-balances.module';
import { BackupModule } from './backup/backup.module';
import { AccountsModule } from './accounts/accounts.module';
import { CostObjectsModule } from './cost-objects/cost-objects.module';
import { AccountBalancesModule } from './account-balances/account-balances.module';
import { RulesModule } from './rules/rules.module';
import { AuthModule } from './auth/auth.module';
import { BankSyncModule } from './bank-sync/bank-sync.module';
import { HaModule } from './ha/ha.module';
import { SimulatorModule } from './simulator/simulator.module';
import { RecurringModule } from './recurring/recurring.module';
import { BudgetsModule } from './budgets/budgets.module';
import { SuggestionsModule } from './suggestions/suggestions.module';
import { AssetsModule } from './assets/assets.module';
import { InvestmentsModule } from './investments/investments.module';
import { LoansModule } from './loans/loans.module';
import { CashModule } from './cash/cash.module';
import { PayeesModule } from './payees/payees.module';
import { TrendsModule } from './trends/trends.module';
import { ConfigModule } from '@nestjs/config';
import { ScheduleModule } from '@nestjs/schedule';

// Note: Static file serving is now handled by AppController
// This provides better control over Home Assistant Ingress path handling

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }), // Load .env files and make ConfigService available globally
    ScheduleModule.forRoot(),
    // A single throttler. With several named throttlers every one of them
    // applies to every route, so a 5/min "login" limiter would have throttled
    // the whole API; that is why the guard used to be disabled, which left the
    // PIN login with no brute-force protection at all. Routes that need a
    // tighter limit override this one with @Throttle({ default: {...} }).
    ThrottlerModule.forRoot([
      {
        name: 'default',
        ttl: 60000, // 1 minute
        limit: 100000, // effectively unlimited for normal use
      },
    ]),
    // Note: ServeStaticModule disabled - static files are now served via AppController
    // This provides better control over Ingress path handling

    // Register all API modules under the /api prefix
    RouterModule.register([
      {
        path: 'api',
        children: [
          AuthModule,
          CategoriesModule,
          TransactionsModule,
          SavingsGoalsModule,
          ReportsModule,
          AdminModule,
          SettingsModule,
          MonthlyBalancesModule,
          BackupModule,
          AccountsModule,
          CostObjectsModule,
          AccountBalancesModule,
          RulesModule,
          BankSyncModule,
          HaModule,
          SimulatorModule,
          RecurringModule,
          BudgetsModule,
          SuggestionsModule,
          InvestmentsModule,
          AssetsModule,
          LoansModule,
          CashModule,
          PayeesModule,
          TrendsModule,
        ],
      },
    ]),

    PrismaModule,
    AuthModule,
    CategoriesModule,
    TransactionsModule,
    SavingsGoalsModule,
    ReportsModule,
    AdminModule,
    SettingsModule,
    MonthlyBalancesModule,
    BackupModule,
    AccountsModule,
    CostObjectsModule,
    AccountBalancesModule,
    RulesModule,
    BankSyncModule,
    HaModule,
    SimulatorModule,
    RecurringModule,
    BudgetsModule,
    SuggestionsModule,
    InvestmentsModule,
    AssetsModule,
    LoansModule,
    CashModule,
    PayeesModule,
    TrendsModule,
  ],
  controllers: [AppController],

  providers: [
    AppService,
    {
      provide: APP_GUARD,
      useClass: ThrottlerGuard,
    },
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer) {
    // Apply security middleware FIRST (before ingress path handling)
    // This strips the Ingress prefix so standard routing works
    consumer
      .apply(IngressSecurityMiddleware, IngressPathMiddleware)
      .forRoutes('*');
  }
}
