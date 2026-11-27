/**
 * Every entity, imported explicitly. The app and the TypeORM CLI both read
 * this list: an entity missing here can't be injected with @InjectRepository()
 * and is ignored by migration:generate.
 */
export const entities: Array<new () => object> = [];
