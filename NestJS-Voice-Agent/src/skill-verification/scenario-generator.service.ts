import { Injectable } from '@nestjs/common';
@Injectable()
export class ScenarioGeneratorService {
  create(role: string) { return { role, prompt: `Practical role scenario for ${role}`, generated: false }; }
}
