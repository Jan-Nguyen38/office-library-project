import { Controller, Get, Post, Body, Patch, Param, Delete, Res } from '@nestjs/common';
import { DocumentsService } from './documents.service';
import { CreateDocumentDto } from './dto/create-document.dto';
import { UpdateDocumentDto } from './dto/update-document.dto';
import type { Response } from 'express';
import { Public } from '../../common/decorators/public.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import type { AuthUser } from '../users/schemas/user.schema';

// Every route except the public share link works only on the caller's own documents
@Controller('documents')
export class DocumentsController {
  constructor(private readonly documentsService: DocumentsService) {}

  @Post()
  create(@Body() createDocumentDto: CreateDocumentDto, @CurrentUser() user: AuthUser) {
    return this.documentsService.create(createDocumentDto, user._id);
  }

  @Get()
  findAll(@CurrentUser() user: AuthUser) {
    return this.documentsService.findAll(user._id);
  }

  @Public()
  @Get('shared/:shareId') // đặt TRÊN @Get(':id'), như /templates/categories ở B2
  findShared(@Param('shareId') shareId: string) {
    return this.documentsService.findShared(shareId);
  }

  @Get(':id')
  findOne(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.documentsService.findOne(id, user._id);
  }

  @Patch(':id')
  update(@Param('id') id: string, @Body() updateDocumentDto: UpdateDocumentDto, @CurrentUser() user: AuthUser) {
    return this.documentsService.update(id, updateDocumentDto, user._id);
  }

  @Get(':id/download')
  async download(@Param('id') id: string, @CurrentUser() user: AuthUser, @Res() res: Response) {
    const { buffer, filename } = await this.documentsService.buildDocs(id, user._id);
    // attachment() adds filename*=UTF-8''… so Vietnamese titles keep their accents
    res.attachment(filename);
    res.set({
      'Content-Type': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'Content-Length': buffer.length,
    })
    return res.send(buffer);
  }

  @Delete(':id')
  remove(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.documentsService.remove(id, user._id);
  }

  @Post(':id/share')
  share(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.documentsService.share(id, user._id);
  }

  @Delete(':id/share')
  unshare(@Param('id') id: string, @CurrentUser() user: AuthUser){
    return this.documentsService.unshare(id, user._id);
  }

}
