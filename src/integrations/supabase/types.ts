export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.18"
  }
  public: {
    Tables: {
      athlete_maxes: {
        Row: {
          athlete_id: string
          exercise_name: string
          id: string
          one_rm: number | null
          unit: string | null
          updated_at: string | null
        }
        ComputedFields: never
        Insert: {
          athlete_id: string
          exercise_name: string
          id?: string
          one_rm?: number | null
          unit?: string | null
          updated_at?: string | null
        }
        Update: {
          athlete_id?: string
          exercise_name?: string
          id?: string
          one_rm?: number | null
          unit?: string | null
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "athlete_maxes_athlete_id_fkey"
            columns: ["athlete_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      bodyweight_logs: {
        Row: {
          athlete_id: string
          bodyweight: number
          id: string
          recorded_at: string | null
          unit: string | null
        }
        ComputedFields: never
        Insert: {
          athlete_id: string
          bodyweight: number
          id?: string
          recorded_at?: string | null
          unit?: string | null
        }
        Update: {
          athlete_id?: string
          bodyweight?: number
          id?: string
          recorded_at?: string | null
          unit?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "bodyweight_logs_athlete_id_fkey"
            columns: ["athlete_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      exercises: {
        Row: {
          coach_id: string | null
          created_at: string | null
          de_sub_type: string | null
          default_effort_mode: string | null
          default_plyo_rating: number | null
          e_tier: number
          id: string
          is_unilateral: boolean
          m_tier: number
          name: string
        }
        ComputedFields: never
        Insert: {
          coach_id?: string | null
          created_at?: string | null
          de_sub_type?: string | null
          default_effort_mode?: string | null
          default_plyo_rating?: number | null
          e_tier?: number
          id?: string
          is_unilateral?: boolean
          m_tier?: number
          name: string
        }
        Update: {
          coach_id?: string | null
          created_at?: string | null
          de_sub_type?: string | null
          default_effort_mode?: string | null
          default_plyo_rating?: number | null
          e_tier?: number
          id?: string
          is_unilateral?: boolean
          m_tier?: number
          name?: string
        }
        Relationships: [
          {
            foreignKeyName: "exercises_coach_id_fkey"
            columns: ["coach_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          bodyweight: number | null
          coach_id: string | null
          created_at: string | null
          date_of_birth: string | null
          email: string
          full_name: string | null
          id: string
          personal_tolerance_threshold: number | null
          role: string | null
          weight_rounding_increment: number | null
          weight_unit: string | null
        }
        ComputedFields: never
        Insert: {
          bodyweight?: number | null
          coach_id?: string | null
          created_at?: string | null
          date_of_birth?: string | null
          email: string
          full_name?: string | null
          id: string
          personal_tolerance_threshold?: number | null
          role?: string | null
          weight_rounding_increment?: number | null
          weight_unit?: string | null
        }
        Update: {
          bodyweight?: number | null
          coach_id?: string | null
          created_at?: string | null
          date_of_birth?: string | null
          email?: string
          full_name?: string | null
          id?: string
          personal_tolerance_threshold?: number | null
          role?: string | null
          weight_rounding_increment?: number | null
          weight_unit?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "profiles_coach_id_fkey"
            columns: ["coach_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      program_template_days: {
        Row: {
          blocks: NonNullable<Json>
          day_slot: string
          id: string
          mesocycle_index: number
          program_id: string
          raw_text: string | null
          title: string
          week_number: number
        }
        ComputedFields: never
        Insert: {
          blocks?: NonNullable<Json>
          day_slot: string
          id?: string
          mesocycle_index?: number
          program_id: string
          raw_text?: string | null
          title: string
          week_number: number
        }
        Update: {
          blocks?: NonNullable<Json>
          day_slot?: string
          id?: string
          mesocycle_index?: number
          program_id?: string
          raw_text?: string | null
          title?: string
          week_number?: number
        }
        Relationships: [
          {
            foreignKeyName: "program_template_days_program_id_fkey"
            columns: ["program_id"]
            isOneToOne: false
            referencedRelation: "program_templates"
            referencedColumns: ["id"]
          },
        ]
      }
      program_templates: {
        Row: {
          coach_id: string
          created_at: string | null
          id: string
          num_weeks: number
          title: string
        }
        ComputedFields: never
        Insert: {
          coach_id: string
          created_at?: string | null
          id?: string
          num_weeks?: number
          title: string
        }
        Update: {
          coach_id?: string
          created_at?: string | null
          id?: string
          num_weeks?: number
          title?: string
        }
        Relationships: [
          {
            foreignKeyName: "program_templates_coach_id_fkey"
            columns: ["coach_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      scheduled_workouts: {
        Row: {
          athlete_id: string
          completed_at: string | null
          completed_mech_stress: number | null
          completed_met_stress: number | null
          day_slot: string
          elapsed_seconds: number
          id: string
          logged_blocks: NonNullable<Json>
          mesocycle_index: number
          paused_seconds: number
          planned_mech_stress: number
          planned_met_stress: number
          prescribed_blocks: NonNullable<Json>
          scheduled_date: string
          source_program_id: string | null
          title: string
          week_number: number
        }
        ComputedFields: never
        Insert: {
          athlete_id: string
          completed_at?: string | null
          completed_mech_stress?: number | null
          completed_met_stress?: number | null
          day_slot?: string
          elapsed_seconds?: number
          id?: string
          logged_blocks?: NonNullable<Json>
          mesocycle_index?: number
          paused_seconds?: number
          planned_mech_stress?: number
          planned_met_stress?: number
          prescribed_blocks?: NonNullable<Json>
          scheduled_date: string
          source_program_id?: string | null
          title: string
          week_number?: number
        }
        Update: {
          athlete_id?: string
          completed_at?: string | null
          completed_mech_stress?: number | null
          completed_met_stress?: number | null
          day_slot?: string
          elapsed_seconds?: number
          id?: string
          logged_blocks?: NonNullable<Json>
          mesocycle_index?: number
          paused_seconds?: number
          planned_mech_stress?: number
          planned_met_stress?: number
          prescribed_blocks?: NonNullable<Json>
          scheduled_date?: string
          source_program_id?: string | null
          title?: string
          week_number?: number
        }
        Relationships: [
          {
            foreignKeyName: "scheduled_workouts_athlete_id_fkey"
            columns: ["athlete_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "scheduled_workouts_source_program_id_fkey"
            columns: ["source_program_id"]
            isOneToOne: false
            referencedRelation: "program_templates"
            referencedColumns: ["id"]
          },
        ]
      }
      user_roles: {
        Row: {
          created_at: string
          id: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          role?: Database["public"]["Enums"]["app_role"]
          user_id?: string
        }
        Relationships: []
      }
      workout_library: {
        Row: {
          blocks: NonNullable<Json>
          coach_id: string
          created_at: string | null
          id: string
          raw_text: string | null
          title: string
        }
        ComputedFields: never
        Insert: {
          blocks?: NonNullable<Json>
          coach_id: string
          created_at?: string | null
          id?: string
          raw_text?: string | null
          title: string
        }
        Update: {
          blocks?: NonNullable<Json>
          coach_id?: string
          created_at?: string | null
          id?: string
          raw_text?: string | null
          title?: string
        }
        Relationships: [
          {
            foreignKeyName: "workout_library_coach_id_fkey"
            columns: ["coach_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      [_ in never]: never
    }
    Enums: {
      app_role: "coach" | "athlete"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {
      app_role: ["coach", "athlete"],
    },
  },
} as const
