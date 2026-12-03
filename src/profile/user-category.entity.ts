import {
    Check,
    Column,
    CreateDateColumn,
    Entity,
    JoinColumn,
    ManyToOne,
    PrimaryGeneratedColumn,
    Unique,
} from 'typeorm';
import type { Relation } from 'typeorm';
import { CategorySuggestion } from '../categories/category-suggestion.entity.js';
import { Category } from '../categories/category.entity.js';
import { User } from '../users/user.entity.js';

/**
 * A category a member shows on their profile (SRS 5.3). It does not depend on
 * services: a member can add one before offering anything, and removing it
 * never touches their services.
 */
@Entity('user_categories')
// "Other" carries a custom name and its suggestion; every other category carries neither (CAT-04).
@Check(
    'chk_user_categories_other',
    `("custom_name" IS NULL) = ("suggestion_id" IS NULL)`,
)
// One row per member and category; under "Other", one per name (case and spacing ignored).
@Unique('uq_user_categories_member_category', [
    'userId',
    'categoryId',
    'nameKey',
])
export class UserCategory {
    @PrimaryGeneratedColumn('uuid')
    id!: string;

    @Column({ name: 'user_id', type: 'uuid' })
    userId!: string;

    @ManyToOne(() => User)
    @JoinColumn({
        name: 'user_id',
        foreignKeyConstraintName: 'fk_user_categories_user',
    })
    user?: Relation<User>;

    @Column({ name: 'category_id', type: 'uuid' })
    categoryId!: string;

    @ManyToOne(() => Category)
    @JoinColumn({
        name: 'category_id',
        foreignKeyConstraintName: 'fk_user_categories_category',
    })
    category?: Relation<Category>;

    /** Only for the "Other" category: the name as the member typed it (2 to 50 characters). */
    @Column({ name: 'custom_name', type: 'varchar', length: 50, nullable: true })
    customName!: string | null;

    /**
     * normalizeName(customName), or '' for a normal category. It exists only so the
     * unique constraint above can be a plain one (a nullable column would let
     * duplicates through, because NULLs are never equal).
     */
    @Column({ name: 'name_key', type: 'varchar', length: 50, default: '' })
    nameKey!: string;

    /** Only for the "Other" category: the suggestion this name counted towards. */
    @Column({ name: 'suggestion_id', type: 'uuid', nullable: true })
    suggestionId!: string | null;

    @ManyToOne(() => CategorySuggestion)
    @JoinColumn({
        name: 'suggestion_id',
        foreignKeyConstraintName: 'fk_user_categories_suggestion',
    })
    suggestion?: Relation<CategorySuggestion>;

    @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
    createdAt!: Date;
}