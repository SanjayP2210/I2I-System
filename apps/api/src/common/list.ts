import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, Max, Min } from 'class-validator';

/** Query of every list endpoint: ?q=&page=&pageSize= (pageSize at most 100, default 25). */
export class ListQuery {
  @IsOptional() @IsString() q?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) pageSize?: number;
  /** Exports only (6b): xlsx (default) or pdf, under the company's letterhead. */
  @IsOptional() @IsIn(['xlsx', 'pdf']) format?: string;
  /** Active or inactive records only, on lists whose rows have an active flag (masters). */
  @IsOptional() @IsIn(['true', 'false']) isActive?: string;
}

/** Every list endpoint returns this envelope (01_DECISIONS #33). */
export interface ListPage<T> { items: T[]; total: number; page: number; pageSize: number }

export function paging(q: { page?: number; pageSize?: number }, defaultSize = 25) {
  const pageSize = Math.min(q.pageSize ?? defaultSize, 100);
  const page = q.page ?? 1;
  return { page, pageSize, take: pageSize, skip: (page - 1) * pageSize };
}

export const listPage = <T>(items: T[], total: number, p: { page: number; pageSize: number }): ListPage<T> =>
  ({ items, total, page: p.page, pageSize: p.pageSize });
