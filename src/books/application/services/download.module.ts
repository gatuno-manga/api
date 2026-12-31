import { RedisModule } from '@api/infrastructure/redis/redis.module';
import { AppConfigModule } from '@app-config/app-config.module';
import { AuthModule } from '@auth/auth.module';
import { DocumentDownloadStrategy } from '@books/application/strategies/document-download.strategy';
import { MarkdownDownloadStrategy } from '@books/application/strategies/markdown-download.strategy';
import { PdfStrategy } from '@books/application/strategies/pdf.strategy';
import { PdfsZipStrategy } from '@books/application/strategies/pdfs-zip.strategy';
import { ZipStrategy } from '@books/application/strategies/zip.strategy';
import { Book } from '@books/infrastructure/database/entities/book.entity';
import { Chapter } from '@books/infrastructure/database/entities/chapter.entity';
import { BookDownloadController } from '@books/infrastructure/http/controllers/book-download.controller';
import { ChapterDownloadController } from '@books/infrastructure/http/controllers/chapter-download.controller';
import { Module, forwardRef } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { FilesModule } from '@src/files/files.module';
import { UsersModule } from '@users/users.module';
import { DownloadCacheService } from './download-cache.service';
import { DownloadService } from './download.service';

@Module({
	imports: [
		TypeOrmModule.forFeature([Chapter, Book]),
		RedisModule,
		AuthModule,
		AppConfigModule,
		FilesModule,
		forwardRef(() => UsersModule),
	],
	controllers: [ChapterDownloadController, BookDownloadController],
	providers: [
		DownloadService,
		DownloadCacheService,
		ZipStrategy,
		PdfStrategy,
		PdfsZipStrategy,
		DocumentDownloadStrategy,
		MarkdownDownloadStrategy,
	],
	exports: [DownloadService],
})
export class DownloadModule {}
