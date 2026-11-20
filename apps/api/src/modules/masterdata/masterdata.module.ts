import { Global, Module } from '@nestjs/common';
import { MASTER_DATA } from '../../contracts/index.js';
import { ModuleRegistry, PersonalDataRegistry } from '../../core/index.js';
import {
  AdminMasterDataController,
  MasterDataController,
  MyMasterDataController,
} from './masterdata.controller.js';
import { CompanyAdminService } from './company-admin.service.js';
import { MASTERDATA_MODULE_KEY, masterDataManifest } from './masterdata.manifest.js';
import { MasterDataReaderService } from './masterdata.reader.js';
import { MasterDataService } from './masterdata.service.js';
import { MyMasterDataService } from './my-masterdata.service.js';

/** Global so other modules can inject the MASTER_DATA contract. */
@Global()
@Module({
  controllers: [MasterDataController, MyMasterDataController, AdminMasterDataController],
  providers: [
    MasterDataService,
    MasterDataReaderService,
    MyMasterDataService,
    CompanyAdminService,
    { provide: MASTER_DATA, useExisting: MasterDataReaderService },
  ],
  exports: [MasterDataService, MASTER_DATA],
})
export class MasterDataModule {
  constructor(
    registry: ModuleRegistry,
    personalData: PersonalDataRegistry,
    mine: MyMasterDataService,
  ) {
    registry.register(masterDataManifest);
    personalData.register({
      moduleKey: MASTERDATA_MODULE_KEY,
      export: (userId) => mine.exportFor(userId),
      erase: (userId) => mine.eraseFor(userId),
    });
  }
}
