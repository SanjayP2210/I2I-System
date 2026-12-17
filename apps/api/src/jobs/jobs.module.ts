import { Body, Controller, Get, HttpCode, Module, Param, Post, Put, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { IsBoolean, IsIn, IsInt, IsObject, IsOptional, Max, Min } from 'class-validator';
import { JOB_CODES, JOB_RUN_STATUSES } from '@erp/shared';
import { AuthUser, CurrentUser, RequirePerm } from '../common/auth';
import { ListQuery } from '../common/list';
import { CommunicationModule } from '../communication/communication.module';
import { JobRunners } from './job-runners';
import { ScheduledJobQueue, ScheduledJobsService } from './jobs.service';

export class UpdateJobDto {
  @IsBoolean() enabled: boolean;
  /** The hour of the day in India (0 to 23) from which the job runs, once a day. */
  @IsInt() @Min(0) @Max(23) runAtHour: number;
  /** The job's limits (JOBS in packages/shared jobs.ts); one left out keeps its value. */
  @IsOptional() @IsObject() values?: Record<string, number>;
  /** 0 when the job was never saved. */
  @IsInt() rowVersion: number;
}
export class JobRunsQuery extends ListQuery {
  @IsOptional() @IsIn(JOB_CODES) job?: string;
  @IsOptional() @IsIn(Object.keys(JOB_RUN_STATUSES)) status?: string;
}

/** Scheduled jobs of the company (6d): switches and limits, the run log, and Run now. */
@ApiTags('scheduled-jobs')
@Controller('scheduled-jobs')
export class ScheduledJobsController {
  constructor(private svc: ScheduledJobsService) {}
  @Get() @RequirePerm('sys.scheduled_job.view') list(@CurrentUser() u: AuthUser) { return this.svc.list(u); }
  /** The run log, newest first (?job=&status=&page=). */
  @Get('runs') @RequirePerm('sys.scheduled_job.view') runs(@CurrentUser() u: AuthUser, @Query() q: JobRunsQuery) { return this.svc.runs(u, q); }
  @Put(':job') @RequirePerm('sys.scheduled_job.edit') update(@CurrentUser() u: AuthUser, @Param('job') job: string, @Body() d: UpdateJobDto) { return this.svc.update(u, job, d); }
  /** Runs the job once, now, also when it is switched off. */
  @Post(':job/run') @HttpCode(200) @RequirePerm('sys.scheduled_job.create') run(@CurrentUser() u: AuthUser, @Param('job') job: string) { return this.svc.runNow(u, job); }
}

@Module({ imports: [CommunicationModule], providers: [ScheduledJobQueue, JobRunners, ScheduledJobsService], controllers: [ScheduledJobsController] })
export class JobsModule {}
