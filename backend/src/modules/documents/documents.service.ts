import { Injectable, Logger, NotFoundException, OnApplicationBootstrap } from '@nestjs/common';
import { CreateDocumentDto } from './dto/create-document.dto';
import { UpdateDocumentDto } from './dto/update-document.dto';
import { UserDoc } from './schemas/user-doc.schema';
import { isValidObjectId, Model } from 'mongoose';
import { InjectModel } from '@nestjs/mongoose';
import { TemplatesService } from '../templates/templates.service';
import { randomUUID } from 'crypto';
import { sanitizeContent } from '../../common/utils/sanitize-html';
import { htmlToDocx } from '../../common/utils/docx';

@Injectable()
export class DocumentsService implements OnApplicationBootstrap {
  private readonly logger = new Logger(DocumentsService.name);

  constructor(
    @InjectModel(UserDoc.name) private readonly userDocModel: Model<UserDoc>,
    private readonly templatesService: TemplatesService,
  ) {}

  // Documents created before sign-in existed have no owner. They are kept, but no one can reach them.
  async onApplicationBootstrap() {
    const orphans = await this.countWithoutOwner();
    if (orphans > 0) this.logger.warn(`${orphans} documents have no ownerId and are not visible to any user`);
  }

  countWithoutOwner() {
    return this.userDocModel.countDocuments({ ownerId: { $exists: false } });
  }

  async create(dto: CreateDocumentDto, ownerId: string) {
    const template = await this.templatesService.findOne(dto.templateId);
    if (!template) {
      throw new NotFoundException('Template not found');
    }
    const {html} = await this.templatesService.getContent(dto.templateId);
    const doc = await this.userDocModel.create({
      title: template.name,
      templateId: template._id,
      ownerId,
      content: sanitizeContent(html)});
    return { _id: doc._id };
  }

  findAll(ownerId: string) {
    return this.userDocModel
    .find({ ownerId })
    .select('-content')
    .sort({updatedAt: -1});
  }

  // Another user's document answers 404, same as a missing one, so its existence does not leak
  async findOne(id: string, ownerId: string) {
    if (!isValidObjectId(id)) throw new NotFoundException('Document not found');
    const doc = await this.userDocModel.findOne({ _id: id, ownerId });
    if (!doc) throw new NotFoundException('Document not found');
    return doc;
  }

  async update(id: string, dto: UpdateDocumentDto, ownerId: string) {
    await this.findOne(id, ownerId);
    const update = dto.content === undefined ? dto : { ...dto, content: sanitizeContent(dto.content) };
    return this.userDocModel.findOneAndUpdate({ _id: id, ownerId }, update, { new: true });
  }

  async buildDocs(id: string, ownerId: string) {
    const doc = await this.findOne(id, ownerId);
    const buffer = await htmlToDocx(doc.content || '<p></p>', {
      font:'Times New Roman',
      fontSize: 26,
    });
    return {buffer, filename: `${doc.title}.docx`};
  }

  async remove(id: string, ownerId: string) {
    await this.findOne(id, ownerId);
    await this.userDocModel.deleteOne({ _id: id, ownerId });
    return {_id: id};
  }

  async share(id: string, ownerId: string) {
    const doc = await this.findOne(id, ownerId); // 404
    if (doc.shareId) return { shareId: doc.shareId }; // đã chia sẻ: trả mã cũ
    const shareId = randomUUID();
    await this.userDocModel.updateOne({ _id: id, ownerId }, { shareId }, { timestamps: false });
    return { shareId };
  }

  async unshare(id: string, ownerId: string) {
    await this.findOne(id, ownerId);
    await this.userDocModel.updateOne({ _id: id, ownerId }, { $unset: { shareId: 1 } }, { timestamps: false });
    return { _id: id };
  }

  async findShared(shareId: string) {
    const doc = await this.userDocModel
      .findOne({ shareId })
      .select('-_id title content updatedAt');
    if (!doc) throw new NotFoundException("The shared link isn't existed or recalled ")
    // Also clean on read: documents saved before sanitizing was added may still hold scripts
    doc.content = sanitizeContent(doc.content);
    return doc;
  }
}
