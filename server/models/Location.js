import mongoose from 'mongoose';

const { Schema } = mongoose;

const countrySchema = new Schema(
  {
    code: { type: String, required: true, unique: true, uppercase: true, trim: true },
    name: { type: String, required: true, trim: true },
    phoneCode: { type: String, default: '' },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true },
);

const stateSchema = new Schema(
  {
    country: { type: Schema.Types.ObjectId, ref: 'Country', required: true },
    code: { type: String, trim: true, uppercase: true },
    name: { type: String, required: true, trim: true },
    type: { type: String, enum: ['state', 'union_territory'], default: 'state' },
    aliases: [{ type: String, trim: true }],
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true },
);
stateSchema.index({ country: 1, name: 1 }, { unique: true });
stateSchema.index({ country: 1, isActive: 1 });

// Stored in the `cities` collection; for India each entry is a district ("City/District").
const citySchema = new Schema(
  {
    state: { type: Schema.Types.ObjectId, ref: 'State', required: true },
    name: { type: String, required: true, trim: true },
    type: { type: String, enum: ['district', 'city'], default: 'district' },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true },
);
citySchema.index({ state: 1, name: 1 }, { unique: true });

export const Country = mongoose.model('Country', countrySchema, 'countries');
export const State = mongoose.model('State', stateSchema, 'states');
export const City = mongoose.model('City', citySchema, 'cities');
